import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm';
import Subagents from '@deepseek-ai/dsh-subagent';
import * as Spawn from '@deepseek-ai/dsh-subagent-spawn-in-process';
import * as Jsonl from '@deepseek-ai/dsh-session-persistence-jsonl';
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit';
// Package checks load the installed tgz; normal tests use the checkout entry.
const Plugin = await import(process.env.TASKFLOW_TEST_PLUGIN ? pathToFileURL(resolve(process.env.TASKFLOW_TEST_PLUGIN)).href : '../index.js');
import { createNoticeSender } from '../src/server/notifications.mjs';
import { defineTool } from '@deepseek-ai/dsh-tools';

const textChunks = text => [{ type: 'block-end', index: 0, block: { type: 'text', text } }, { type: 'finish', reason: { kind: 'stop' } }];
const toolChunks = (name, args, id) => [{ type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: JSON.stringify(args) } }, { type: 'finish', reason: { kind: 'tool-calls' } }];
const until = async (condition, timeout = 12000) => { const end = Date.now() + timeout; while (!condition()) { if (Date.now() > end) throw new Error('Host integration timed out'); await new Promise(r => setTimeout(r, 10)); } };

test('A failed notice flush retries persistence, and the same parent session queues only one message', async () => {
  let writes = 0; const inbox = { nextStep: [], nextTurn: [] }, agent = { inbox, session: { snapshotEvents: () => [] }, steer: m => inbox.nextStep.push(m) };
  const notify = createNoticeSender({ agents: { get: () => agent }, sessions: { flush: async () => ++writes > 1 } });
  const n = { id: 'notice-id', taskId: 'T-001', targetSessionId: 'parent', report: { summary: 'Completed' } };
  await assert.rejects(notify(n), /not yet persisted/); assert.equal(await notify(n), true); assert.equal(writes, 2); assert.equal(inbox.nextStep.length, 1);
});

test('Real AgentLoop planning checks: missing-plan recovery, real string arguments, tool gating, short questions, and bounded retries', { timeout: 25000 }, async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/planning-host-'));
  const ctx = new Context(), counts = new Map(); let writes = 0;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    await ctx.plugin(Jsonl, { root: join(dir, 'sessions'), compression: 'none' });
    await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 });
    await ctx.plugin(Spawn, { providerName: 'spawn' });
    ctx.tools.register(defineTool({ name: 'fixture_write', description: 'Records business execution count', parameters: {}, output: { schema: { type: 'json' }, render: () => [] }, execute: async () => ({ writes: ++writes }) }));
    ctx.llm.registerAdapter(['planning-fixture'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        const sid = options.sessionId, count = counts.get(sid) ?? 0; counts.set(sid, count + 1);
        if (count > 6) throw new Error('Planning retries did not converge');
        if (sid === 'short' && count === 0) yield* toolChunks('taskflow_assess', { needsPlan: false, reason: 'Single concept explanation with no execution steps' }, 'short-assess');
        else if (sid === 'guarded' && count === 0) yield* toolChunks('fixture_write', {}, 'guard-write');
        else if (sid === 'invalid') yield* toolChunks('taskflow_plan', { title: 'Invalid input', goal: 'Test the retry limit', tasks: '[]' }, `invalid-${count}`);
        else if (['retry', 'guarded'].includes(sid) && count === 1) yield* toolChunks('taskflow_plan', { title: 'Real argument replay', goal: 'Confirm the plan is recorded', tasks: '[{"title":"probe task","complexity":"low","independent":false}]' }, `${sid}-plan`);
        else yield* textChunks('The answer or plan document has been output.');
      }
    }());
    await ctx.plugin(Plugin, { dataDir: join(dir, 'taskflow'), maxDepth: 2, maxConcurrent: 1 });
    const harness = await mountAgentLoopTestHarness(ctx);
    for (const sid of ['retry', 'guarded', 'short', 'stubborn', 'invalid']) {
      const agent = await harness.create(sid, { provider: 'planning-fixture', model: 'scripted', maxTokens: 1000 }, { cwd: process.cwd() });
      agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: sid === 'short' ? 'Explain a concept' : 'Analyze the SDK and plan the development tasks' }] }));
      await agent.whenIdle();
      if (['retry', 'guarded'].includes(sid)) {
        assert.ok(ctx.taskflow.service.view(sid).plan);
        assert.equal(ctx.taskflow.planning.view(sid), null);
      } else {
        assert.equal(ctx.taskflow.service.view(sid).plan, null);
        assert.equal(ctx.taskflow.planning.view(sid).phase, sid === 'short' ? 'skipped' : 'blocked');
      }
      if (sid === 'retry') assert.equal(agent.session.snapshotEvents().filter(e => e.type === 'user/message' && e.data.source?.summary === 'Task plan not recorded check').length, 1);
    }
    assert.equal(writes, 0, 'Business tools do not run without a checklist or a short-question judgment');
    assert.equal(counts.get('short'), 2); assert.equal(counts.get('stubborn'), 3); assert.equal(counts.get('invalid'), 4);
  } finally {
    await ctx.taskflow?.runtime.dispose();
    for (const agent of ctx.agents?.list?.() ?? []) agent.cancel({ kind: 'disposed' });
    await Promise.allSettled((ctx.agents?.list?.() ?? []).map(a => a.whenIdle()));
    await ctx.fiber.dispose();
  }
});

test('Real DSH rc.2 AgentLoop: model planning, inline execution, spawned child sessions, structured completion, and parent notification', { timeout: 25000 }, async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/host-'));
  const ctx = new Context(); const requests = [], errors = []; let adapter;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    await ctx.plugin(Jsonl, { root: join(dir, 'sessions'), compression: 'none' });
    await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 });
    await ctx.plugin(Spawn, { providerName: 'spawn' });
    const counts = new Map();
    adapter = new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        requests.push(options); const sid = options.sessionId, count = counts.get(sid) ?? 0; counts.set(sid, count + 1);
        if (count > 12) throw new Error(`Unexpected repeated requests for ${sid}`);
        if (sid !== 'taskflow-main') {
          const own = ctx.taskflow.service.view(sid).currentTaskId;
          if (own !== 'T-002' && ctx.taskflow.planning.taskToAssess({ session: { id: sid } })) { yield* toolChunks('taskflow_assess', { needsPlan: false, reason: 'Leaf work in the test needs only one action, so no further splitting', taskId: own }, `${sid}-assess`); return; }
          if (own === 'T-002' && count === 0) yield* toolChunks('taskflow_add', { tasks: [{ title: 'Independent submodule', complexity: 'high', independent: true }] }, `${sid}-${count}`);
          else if (own === 'T-002' && count === 1) yield* toolChunks('taskflow_start', { taskId: 'T-003' }, `${sid}-${count}`);
          else if (own === 'T-002' && count === 2) yield* toolChunks('taskflow_wait', { taskId: 'T-002' }, `${sid}-${count}`);
          else yield* toolChunks('structured_output', { status: 'completed', summary: 'Child session actually completed execution' }, `${sid}-${count}`);
          return;
        }
        if (count === 0) yield* toolChunks('taskflow_plan', { title: 'Integration acceptance', goal: 'Verify the persistent plan and real child sessions', tasks: [{ title: 'Prepare context' }, { title: 'Independent implementation', complexity: 'high', independent: true }] }, `main-${count}`);
        else if (count === 1) yield* toolChunks('taskflow_start', { taskId: 'T-001' }, `main-${count}`);
        else if (count === 2) yield* toolChunks('inline_probe', {}, `main-${count}`);
        else if (count === 3) { const t = ctx.taskflow.service.view(sid).plan.tasks['T-001']; yield* toolChunks('taskflow_complete', { taskId: t.id, version: t.version, attemptId: t.attempt.id, summary: 'Context prepared' }, `main-${count}`); }
        else if (count === 4) yield* toolChunks('taskflow_start', { taskId: 'T-002' }, `main-${count}`);
        else yield* textChunks('Continue the main task; completed items need no re-verification.');
      }
    }();
    ctx.llm.registerAdapter(['fixture'], adapter);
    ctx.tools.register(defineTool({ name: 'inline_probe', description: 'Returns the actual tool execution record', parameters: {}, output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] }, execute: async () => 'inline-probe-real-output', presentCall: () => ({ card: 'generic' }), presentResult: () => ({ card: 'generic' }) }));
    await ctx.plugin(Plugin, { dataDir: join(dir, 'taskflow'), maxDepth: 2, maxConcurrent: 1 });
    const harness = await mountAgentLoopTestHarness(ctx);
    const agent = await harness.create('taskflow-main', { provider: 'fixture', model: 'scripted', maxTokens: 2000 }, { cwd: process.cwd() });
    ctx.on('tools/result', (_exec, result) => { if (result.isError) errors.push(result); }, { global: true });
    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Complete the persistent task orchestration integration check, verifying inline items and independent child sessions separately.' }] }));
    await until(() => ctx.taskflow.service.view('taskflow-main').plan?.tasks['T-002'].status === 'completed').catch(error => { throw new Error(`${error.message}: ${JSON.stringify({ errors, view: ctx.taskflow.service.view('taskflow-main'), requests: requests.length })}`, { cause: error }); });
    await until(() => ctx.taskflow.service.store.read().outbox.every(n => n.delivered));
    await agent.whenIdle();
    assert.deepEqual(errors, []);
    const view = ctx.taskflow.service.view('taskflow-main'); assert.equal(view.plan.tasks['T-001'].status, 'completed'); assert.equal(view.plan.tasks['T-002'].status, 'completed');
    ctx.taskflow.records.kick(); await ctx.taskflow.records.idle();
    const inline = ctx.taskflow.service.view('taskflow-main').plan.tasks['T-001'];
    assert.equal(inline.recordSession?.created, true, JSON.stringify(inline));
    assert.equal(ctx.sessions.get(inline.recordSession.id).header.parentSession, 'taskflow-main');
    assert.match(JSON.stringify(ctx.sessions.get(inline.recordSession.id).snapshotEvents()), /Context prepared/);
    assert.match(JSON.stringify(ctx.sessions.get(inline.recordSession.id).snapshotEvents()), /inline-probe-real-output/);
    assert.ok(view.plan.tasks['T-002'].executionSessionId); assert.notEqual(view.plan.tasks['T-002'].executionSessionId, 'taskflow-main');
    assert.equal(view.plan.tasks['T-003'].status, 'completed');
    // Check the actual host's persisted parent address, not just our ledger.
    const sessionFiles = (await readdir(join(dir, 'sessions'), { recursive: true })).filter(path => /session\.v\d+\.jsonl$/.test(path));
    const headers = new Map();
    for (const file of sessionFiles) { const header = JSON.parse((await readFile(join(dir, 'sessions', file), 'utf8')).split('\n', 1)[0]); headers.set(header.id, header); }
    const childId = view.plan.tasks['T-002'].executionSessionId, grandId = view.plan.tasks['T-003'].executionSessionId;
    assert.equal(headers.get(childId)?.parentSession, 'taskflow-main');
    assert.equal(headers.get(grandId)?.parentSession, childId);
    const notices = agent.session.snapshotEvents().filter(e => e.type === 'user/message' && e.data.source?.kind === 'taskflow' && e.data.source?.summary?.endsWith('completed'));
    assert.equal(notices.filter(e => e.data.source.summary === 'T-002 completed').length, 1);
    assert.equal(notices.filter(e => e.data.source.summary === 'T-003 completed').length, 0, 'Grandchild tasks cannot skip their direct parent session to notify the main session');
    assert.ok(agent.session.snapshotEvents().some(e => e.type === 'system/message' && JSON.stringify(e.data).includes('taskflow_plan'))); assert.ok(requests.some(r => r.sessionId !== 'taskflow-main'));
    const before = JSON.stringify(view.plan.tasks);
    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Check progress and keep existing tasks.' }] })); await agent.whenIdle();
    assert.equal(JSON.stringify(ctx.taskflow.service.view('taskflow-main').plan.tasks), before);
    const disk = JSON.parse(await readFile(join(dir, 'taskflow/taskflow.json'), 'utf8')); assert.equal(Object.keys(disk.plans).length, 1); assert.ok(disk.outbox.every(n => n.delivered));
  } finally {
    if (ctx.taskflow) await ctx.taskflow.runtime.dispose();
    for (const agent of ctx.agents?.list?.() ?? []) agent.cancel({ kind: 'disposed' });
    await Promise.allSettled((ctx.agents?.list?.() ?? []).map(a => a.whenIdle()));
    await ctx.fiber.dispose();
  }
});

test('Clicking continue restores the parent task through the real AgentLoop, keeps completed children, and re-runs the grandchild session', { timeout: 25000 }, async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/resume-host-'));
  const ctx = new Context(); let grandRuns = 0, rootSteps = 0; const errors = [];
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    await ctx.plugin(Jsonl, { root: join(dir, 'sessions'), compression: 'none' });
    await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 });
    await ctx.plugin(Spawn, { providerName: 'spawn' });
    ctx.llm.registerAdapter(['resume-fixture'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        const sid = options.sessionId, p = ctx.taskflow.service.view(sid).plan;
        const needs = ctx.taskflow.planning.taskToAssess({ session: { id: sid } });
        if (needs) { yield* toolChunks('taskflow_assess', { needsPlan: false, reason: 'Concrete execution requirements already exist, so this layer can finish directly', taskId: needs.id }, `${sid}-assess`); return; }
        if (sid === 'resume-main') {
          const step = rootSteps++;
          if (step === 0) yield* toolChunks('taskflow_status', {}, 'root-list');
          else if (step === 1) yield* toolChunks('taskflow_start', { taskId: 'T-001' }, 'root-resume');
          else yield* textChunks('Execution submitted; no parent-session review needed.');
        } else if (ctx.taskflow.service.view(sid).currentTaskId === 'T-003') {
          const run = ++grandRuns;
          yield* toolChunks('structured_output', { status: run === 1 ? 'blocked' : 'completed', summary: run === 1 ? 'Missing platform access method' : 'Access provided; actually completed' }, `${sid}-final`);
        } else {
          const done = p.tasks['T-002'], grand = p.tasks['T-003'];
          if (done.status === 'pending') yield* toolChunks('taskflow_start', { taskId: done.id }, `${sid}-start-simple`);
          else if (done.status === 'running') yield* toolChunks('taskflow_complete', { taskId: done.id, version: done.version, attemptId: done.attempt.id, summary: 'Non-repeatable preparation result saved' }, `${sid}-simple-done`);
          else if (grand.status === 'blocked' && p.tasks['T-001'].attempts === 1) yield* toolChunks('structured_output', { status: 'blocked', summary: 'Waiting for the platform access method' }, `${sid}-blocked`);
          else if (['pending', 'blocked'].includes(grand.status)) yield* toolChunks('taskflow_start', { taskId: grand.id }, `${sid}-start-grand`);
          else if (['queued', 'running'].includes(grand.status)) yield* toolChunks('taskflow_wait', { taskId: 'T-001' }, `${sid}-wait`);
          else yield* toolChunks('structured_output', { status: 'completed', summary: 'Subtree actually completed' }, `${sid}-final`);
        }
      }
    }());
    await ctx.plugin(Plugin, { dataDir: join(dir, 'taskflow'), maxDepth: 2, maxConcurrent: 1 });
    const harness = await mountAgentLoopTestHarness(ctx);
    const agent = await harness.create('resume-main', { provider: 'resume-fixture', model: 'scripted', maxTokens: 2000 }, { cwd: process.cwd() });
    ctx.on('tools/result', (_exec, result) => { if (result.isError) errors.push(result); }, { global: true });
    const service = ctx.taskflow.service;
    await service.create('resume-main', { title: 'Blocked recovery', goal: 'Verify grandchild sessions and completion records', tasks: [{ title: 'Parent task', mode: 'delegate', ref: 'p' }, { title: 'Preparation', parentId: 'p' }, { title: 'Independent complex item', parentId: 'p', complexity: 'high', independent: true, mode: 'inline' }] });
    await service.start('resume-main', 'T-001');
    await until(() => service.view('resume-main').plan.tasks['T-003'].status === 'blocked');
    await until(() => service.view('resume-main').plan.tasks['T-001'].status === 'blocked');
    const before = service.view('resume-main').plan, oldChild = before.tasks['T-001'].executionSessionId, saved = structuredClone(before.tasks['T-002']);
    assert.equal(rootSteps, 0);
    await ctx.taskflow.actions.resume('resume-main', 'T-003', 1);
    await until(() => service.view('resume-main').plan.tasks['T-001'].status === 'completed');
    await agent.whenIdle();
    const after = service.view('resume-main').plan;
    assert.deepEqual(errors, []); assert.equal(grandRuns, 2); assert.deepEqual(after.tasks['T-002'], saved);
    assert.notEqual(after.tasks['T-001'].executionSessionId, oldChild);
    assert.equal(after.tasks['T-003'].executionParentSessionId, after.tasks['T-001'].executionSessionId);
    assert.equal(after.tasks['T-003'].mode, 'delegate');
    assert.ok(agent.session.snapshotEvents().some(e => e.type === 'subagent/catalog'));
  } finally {
    await ctx.taskflow?.runtime.dispose();
    for (const agent of ctx.agents?.list?.() ?? []) agent.cancel({ kind: 'disposed' });
    await Promise.allSettled((ctx.agents?.list?.() ?? []).map(a => a.whenIdle()));
    await ctx.fiber.dispose();
  }
});

test('Per-layer pre-execution judgment: child sessions split grandchildren dynamically and grandchild sessions split again, preserving real parent-child links', { timeout: 20000 }, async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/recursive-assessment-'));
  const ctx = new Context(), steps = new Map(), assessed = new Set(), errors = [];
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    await ctx.plugin(Jsonl, { root: join(dir, 'sessions'), compression: 'none' });
    await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 }); await ctx.plugin(Spawn, { providerName: 'spawn' });
    ctx.llm.registerAdapter(['recursive-fixture'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        const sid = options.sessionId, view = ctx.taskflow.service.view(sid), plan = view.plan, own = view.currentTaskId;
        const step = (steps.get(sid) || 0) + 1; steps.set(sid, step); if (step > 20) throw new Error('Recursive check did not converge');
        if (sid === 'recursive-main') {
          if (plan.tasks['T-001'].status === 'pending') yield* toolChunks('taskflow_start', { taskId: 'T-001' }, `${sid}-${step}`);
          else yield* textChunks('Executing the existing plan.');
          return;
        }
        const task = plan.tasks[own], isContainer = task.id === 'T-001' || task.id === 'T-002';
        if (ctx.taskflow.planning.taskToAssess({ session: { id: sid } })) {
          assert.match(options.messages.at(-1).content[0].text, /pre-execution decomposition check/);
          assessed.add(task.id);
          if (!task.decomposition?.needsSplit) yield* toolChunks('taskflow_assess', { needsPlan: true, reason: 'Contains components that must be delivered separately', taskId: task.id }, `${sid}-${step}`);
          else yield* toolChunks('taskflow_add', { parentId: task.id, tasks: task.id === 'T-001' ? [{ title: 'Parse module', complexity: 'high', independent: true }] : [{ title: 'Validate format', complexity: 'low' }, { title: 'Save results', complexity: 'low' }] }, `${sid}-${step}`);
          return;
        }
        if (isContainer) {
          const children = Object.values(plan.tasks).filter(t => t.parentId === task.id), pending = children.find(t => t.status === 'pending');
          if (pending) yield* toolChunks('taskflow_start', { taskId: pending.id }, `${sid}-${step}`);
          else if (children.some(t => ['queued', 'running'].includes(t.status))) yield* toolChunks('taskflow_wait', { taskId: task.id }, `${sid}-${step}`);
          else yield* toolChunks('structured_output', { status: 'completed', summary: 'All component items completed; no parent-session review needed' }, `${sid}-${step}`);
        } else yield* toolChunks('taskflow_complete', { taskId: task.id, version: task.version, attemptId: task.attempt.id, summary: 'This layer actual work completed' }, `${sid}-${step}`);
      }
    }());
    await ctx.plugin(Plugin, { dataDir: join(dir, 'taskflow'), maxDepth: 2, maxConcurrent: 1 });
    const harness = await mountAgentLoopTestHarness(ctx);
    const agent = await harness.create('recursive-main', { provider: 'recursive-fixture', model: 'scripted' }, { cwd: process.cwd() });
    ctx.on('tools/result', (_exec, result) => { if (result.isError) errors.push(result); }, { global: true });
    await ctx.taskflow.service.create('recursive-main', { title: 'Document import', goal: 'Automatic layer-by-layer decomposition', tasks: [{ title: 'Implement import', complexity: 'high', independent: true }] });
    ctx.taskflow.records.kick(); await ctx.taskflow.records.idle();
    assert.equal((await ctx.sessionPersistence.list()).length, 1, 'Planning alone creates only the main session, with no item sessions');
    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Execute the existing plan and decide by complexity whether each layer keeps splitting.' }] }));
    await until(() => ctx.taskflow.service.view('recursive-main').plan.tasks['T-001'].status === 'completed');
    await agent.whenIdle(); ctx.taskflow.records.kick(); await ctx.taskflow.records.idle();
    const p = ctx.taskflow.service.view('recursive-main').plan;
    assert.deepEqual(errors, []); assert.deepEqual([...assessed].sort(), ['T-001', 'T-002']);
    assert.equal(Object.keys(p.tasks).length, 4); assert.ok(Object.values(p.tasks).every(t => t.status === 'completed'));
    for (const id of ['T-001', 'T-002']) assert.equal(p.tasks[id].decomposition.needsSplit, true);
    assert.equal(p.tasks['T-002'].executionParentSessionId, p.tasks['T-001'].executionSessionId);
    for (const id of ['T-003', 'T-004']) assert.equal(p.tasks[id].recordSession.parentSessionId, p.tasks['T-002'].executionSessionId);
    const saved = await ctx.sessionPersistence.open(p.tasks['T-002'].executionSessionId, 'read');
    try { assert.equal(saved.header.parentSession, p.tasks['T-001'].executionSessionId); } finally { await saved.close(); }
  } finally {
    await ctx.taskflow?.runtime.dispose(); for (const a of ctx.agents?.list?.() ?? []) a.cancel({ kind: 'disposed' });
    await Promise.allSettled((ctx.agents?.list?.() ?? []).map(a => a.whenIdle())); await ctx.fiber.dispose();
  }
});

test('A resumed cold main session keeps its persistent model route, and clicking continue actually wakes it to complete the inline task', { timeout: 20000 }, async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/cold-host-'));
  const ctx = new Context(); let priming = true;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    await ctx.plugin(Jsonl, { root: join(dir, 'sessions'), compression: 'none' });
    await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 }); await ctx.plugin(Spawn, { providerName: 'spawn' });
    ctx.llm.registerAdapter(['cold-fixture'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        assert.equal(options.provider, 'cold-fixture');
        if (priming) { yield* textChunks('Model route established.'); return; }
        const task = ctx.taskflow.service.view('cold-main').plan.tasks['T-001'];
        if (task.status === 'pending') yield* toolChunks('taskflow_start', { taskId: task.id }, 'cold-start');
        else if (task.status === 'running') yield* toolChunks('taskflow_complete', { taskId: task.id, version: task.version, attemptId: task.attempt.id, summary: 'Cold-recovery execution actually completed' }, 'cold-done');
        else yield* textChunks('Completed.');
      }
    }());
    await ctx.plugin(Plugin, { dataDir: join(dir, 'taskflow') }); await mountAgentLoopTestHarness(ctx);
    await ctx.taskflow.service.create('cold-main', { title: 'Cold recovery', goal: 'Restore the real session', tasks: [{ title: 'Actual execution' }] });
    const handle = await ctx.agents.create({ sessionId: 'cold-main', meta: { cwd: process.cwd() }, agentOptions: { provider: 'cold-fixture', model: 'scripted' } });
    handle.agent.model?.select({ provider: 'cold-fixture', model: 'scripted' });
    handle.agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Keep the plan and confirm the model route without starting tasks.' }] })); await handle.agent.whenIdle(); priming = false;
    assert.ok(await ctx.sessions.flush(handle.agent.session)); await handle.dispose(); assert.equal(ctx.agents.get('cold-main'), undefined);
    await ctx.taskflow.actions.resume('cold-main', 'T-001', 1);
    await until(() => ctx.taskflow.service.view('cold-main').plan.tasks['T-001'].status === 'completed');
    await ctx.agents.get('cold-main').whenIdle();
  } finally {
    await ctx.taskflow?.runtime.dispose();
    for (const agent of ctx.agents?.list?.() ?? []) agent.cancel({ kind: 'disposed' });
    await Promise.allSettled((ctx.agents?.list?.() ?? []).map(a => a.whenIdle())); await ctx.fiber.dispose();
  }
});
