import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import * as Jsonl from '@deepseek-ai/dsh-session-persistence-jsonl';
import Subagents, { foldSubagentDescriptor } from '@deepseek-ai/dsh-subagent';
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';
import { InlineSessions } from '../src/server/inline-sessions.mjs';
import { registerTools } from '../src/server/tools.mjs';
import { createAssistantMessage, createToolResultMessage } from '@deepseek-ai/dsh-llm';
const model = process.env.TASKFLOW_TEST_PLUGIN ? null : await import('../src/client/model.mjs');

test('Progress and key results land in the current item child session, late tool results never leak into the next item, and completion summaries are saved first', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/task-journal-'));
  const ctx = new Context(), service = new TaskService(new MemoryStore()), errors = [], tools = new Map(); let records;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true }); await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, {});
    records = new InlineSessions(ctx, service, error => errors.push(error));
    const parent = await records.acquire('parent', { cwd: process.cwd() });
    registerTools({ tools: { register: tool => tools.set(tool.name, tool) } }, service, {}, null, records);
    const p = await service.create('parent', { title: 'Process ownership', goal: 'Notify only the final result', tasks: [{ title: 'Current inline item' }, { title: 'Follow-up item' }, { title: 'Delegated item', mode: 'delegate' }] });
    const first = await service.start('parent', 'T-001');
    const progress = await tools.get('taskflow_progress').execute({ content: 'Directory survey completed; two kinds of import entry points found' }, { agent: { session: parent.session }, signal: new AbortController().signal, callId: 'progress-1' });
    assert.equal(progress.taskId, first.id); assert.notEqual(progress.sessionId, 'parent');
    assert.match(JSON.stringify(ctx.sessions.get(progress.sessionId).snapshotEvents()), /Directory survey completed/);
    assert.doesNotMatch(JSON.stringify(parent.session.snapshotEvents()), /Directory survey completed/); assert.equal(service.store.read().outbox.length, 0);
    records.capture(parent.session, { type: 'request/header', seq: 4997, data: { step: 2, header: { config: { provider: 'fixture', model: 'task-journal' } } } });
    records.capture(parent.session, { type: 'assistant/message', seq: 4998, data: { message: createAssistantMessage({ source: { provider: 'fixture', model: 'task-journal' }, content: [{ type: 'reasoning', text: 'PRIVATE_REASONING_NOT_A_PROGRESS_RECORD' }, { type: 'text', text: 'Two entry points confirmed; next, check import validation.' }] }) } });
    records.capture(parent.session, { type: 'tool/call', seq: 5000, time: 1000, data: { name: 'read_file', callId: 'slow-read', arguments: '{"path":"one.md"}' } });
    await service.settle('parent', first.id, first.attempt.id, first.version, { status: 'completed', summary: 'First item completed' });
    await service.start('parent', 'T-002');
    records.capture(parent.session, { type: 'tool/result', seq: 5001, time: 2300, data: { message: { toolCallId: 'slow-read', content: [{ type: 'text', text: 'Key read result of the first item' }] } } });
    await records.idle();
    assert.match(JSON.stringify(ctx.sessions.get(progress.sessionId).snapshotEvents()), /Key read result of the first item/);
    const messages = ctx.sessions.get(progress.sessionId).snapshotEvents().filter(e => e.type === 'user/message').map(e => e.data);
    for (const category of ['model-call', 'model-output', 'tool-call', 'tool-result', 'progress']) assert.ok(messages.some(m => m.source.record?.category === category), `Missing readable record kind: ${category}`);
    const output = messages.find(m => m.source.record?.category === 'model-output'); assert.match(output.content[0].text, /Two entry points confirmed/); assert.deepEqual(output.source.record.model, { provider: 'fixture', model: 'task-journal' });
    assert.doesNotMatch(JSON.stringify(messages), /PRIVATE_REASONING_NOT_A_PROGRESS_RECORD/);
    const toolResult = messages.find(m => m.source.record?.category === 'tool-result'); assert.equal(toolResult.source.record.tool, 'read_file'); assert.equal(toolResult.source.record.durationMs, 1300);
    const second = service.view('parent').plan.tasks['T-002']; assert.doesNotMatch(JSON.stringify(ctx.sessions.get(second.recordSession.id).snapshotEvents()), /Key read result of the first item/);
    await assert.rejects(tools.get('taskflow_progress').execute({ taskId: 'T-001', content: 'Cannot impersonate another task' }, { agent: { session: parent.session }, signal: new AbortController().signal, callId: 'wrong' }), /only be saved to the task currently executing/);
    await service.add('parent', [{ title: 'Nested inline child' }], second.id);
    const nested = await service.start('parent', 'T-004'); await records.progress('parent', nested.id, 'Process finding that belongs only to the grandchild item', 'nested-progress');
    await service.settle('parent', nested.id, nested.attempt.id, nested.version, { status: 'completed', summary: 'Grandchild item final artifact' });
    await records.result(service.store.read().outbox.find(n => n.taskId === nested.id));
    const parentRecord = JSON.stringify(ctx.sessions.get(second.recordSession.id).snapshotEvents());
    assert.match(parentRecord, /Grandchild item final artifact/); assert.doesNotMatch(parentRecord, /Process finding that belongs only to the grandchild item/);
    const delegated = await service.start('parent', 'T-003'), child = await records.acquire('delegate-child', { parentSession: 'parent', cwd: process.cwd(), origin: 'subagent' });
    await service.bind(p.id, delegated.id, delegated.attempt.id, child.session.id); await service.activationReady(p.id, delegated.id, delegated.attempt.id);
    const ownProgress = await records.progress(child.session.id, delegated.id, 'Independent parsing completed; validation samples passed', 'delegate-progress');
    assert.equal(ownProgress.sessionId, child.session.id); assert.doesNotMatch(JSON.stringify(parent.session.snapshotEvents()), /Independent parsing completed/);
    await service.settle(child.session.id, delegated.id, delegated.attempt.id, delegated.version, { status: 'completed', summary: 'Final artifact: parser.mjs; all samples passed' }, true);
    const notice = service.store.read().outbox.find(n => n.taskId === delegated.id);
    assert.equal(await records.result(notice), true);
    const events = JSON.stringify(child.session.snapshotEvents()); assert.match(events, /Independent parsing completed/); assert.match(events, /Final artifact: parser\.mjs/);
    const count = child.session.snapshotEvents().length; await records.result(notice); assert.equal(child.session.snapshotEvents().length, count, 'Saving the final result twice is idempotent');
    assert.doesNotMatch(JSON.stringify(parent.session.snapshotEvents()), /Final artifact: parser\.mjs/, 'The record service never notifies the parent task on its own');
    await child.release(); await parent.release(); assert.deepEqual(errors, []);
  } finally { await records?.dispose(); await ctx.fiber.dispose(); }
});

test('Planning creates no sessions; sessions appear hierarchically only as items execute, and delegated children likewise wait for their real start', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/inline-tree-'));
  const ctx = new Context(), service = new TaskService(new MemoryStore()), errors = []; let records;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true }); await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, {});
    records = new InlineSessions(ctx, service, e => errors.push(e)); const root = await records.acquire('parent', { cwd: process.cwd() }); await root.release();
    const p = await service.create('parent', { title: 'Inline tree', goal: 'Preserve hierarchy', tasks: [{ title: 'Entry', ref: 'entry' }, { title: 'Form', parentId: 'entry', ref: 'form' }, { title: 'Error messages', parentId: 'form' }, { title: 'Independent parsing', mode: 'delegate', ref: 'parse' }, { title: 'Parsing validation', parentId: 'parse' }] });
    records.kick(); await records.idle(); assert.deepEqual(errors, []);
    let plan = service.view('parent').plan;
    for (const t of Object.values(plan.tasks)) assert.equal(t.recordSession, undefined);
    if (model) {
      const legacy = structuredClone(plan); legacy.tasks['T-001'].recordSession = { id: 'old-unstarted', parentSessionId: 'parent', created: true };
      assert.equal(model.sessionTree(legacy).length, 0, 'Unstarted records created early by older versions are hidden');
      assert.equal(legacy.tasks['T-001'].recordSession.id, 'old-unstarted', 'Hidden, not deleted');
      legacy.tasks['T-001'].attempts = 1; assert.equal(model.sessionTree(legacy).length, 1, 'The original record reappears after execution');
    }
    assert.equal((await ctx.sessionPersistence.list()).length, 1, 'Planning alone leaves only the main session');
    await assert.rejects(service.start('parent', 'T-002'), { code: 'owner' });
    await assert.rejects(service.reserveRecord(p.id, 'T-001'), { code: 'state' });
    await service.start('parent', 'T-001'); records.kick(); await records.idle();
    plan = service.view('parent').plan; assert.equal(plan.tasks['T-001'].recordSession.created, true);
    assert.equal(plan.tasks['T-002'].recordSession, undefined); assert.equal(plan.tasks['T-003'].recordSession, undefined);
    await service.start('parent', 'T-002'); records.kick(); await records.idle();
    plan = service.view('parent').plan; assert.equal(plan.tasks['T-002'].recordSession.created, true); assert.equal(plan.tasks['T-003'].recordSession, undefined);
    await service.start('parent', 'T-003'); records.kick(); await records.idle(); plan = service.view('parent').plan;
    const [entry, form, validation] = ['T-001', 'T-002', 'T-003'].map(id => plan.tasks[id].recordSession);
    assert.equal(entry.parentSessionId, 'parent'); assert.equal(form.parentSessionId, entry.id); assert.equal(validation.parentSessionId, form.id);
    for (const record of [entry, form, validation]) assert.equal(ctx.sessions.get(record.id).header.parentSession, record.parentSessionId);
    assert.equal(plan.tasks['T-005'].recordSession, undefined, 'The delegated parent session does not exist yet, so nothing may hang off the main session');
    assert.equal(ctx.agents.list().length, 0); assert.equal(plan.active.parent, 'T-003');
    if (model) { const tree = model.sessionTree(plan); assert.equal(tree[0].children[0].children[0].id, 'T-003'); }
    const before = (await ctx.sessionPersistence.list()).length; records.kick(); await records.idle(); assert.equal((await ctx.sessionPersistence.list()).length, before);
    const t = await service.start('parent', 'T-004'); const child = await records.acquire('parser', { cwd: process.cwd(), parentSession: 'parent', origin: 'subagent' });
    await service.bind(p.id, t.id, t.attempt.id, 'parser'); await service.activationReady(p.id, t.id, t.attempt.id); records.kick(); await records.idle();
    plan = service.view('parent').plan; assert.equal(plan.tasks['T-005'].recordSession, undefined);
    await service.start('parser', 'T-005'); records.kick(); await records.idle();
    plan = service.view('parent').plan; assert.equal(plan.tasks['T-005'].recordSession.parentSessionId, 'parser'); assert.equal(plan.tasks['T-005'].recordSession.created, true);
    await child.release(); assert.deepEqual(errors, []);
  } finally { await records?.dispose(); await ctx.fiber.dispose(); }
});

test('Inline items create real read-only child sessions; cold parents are backfilled, reloads are idempotent, and no model is called', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/inline-record-'));
  let state, recordId, firstCount;
  for (let pass = 0; pass < 2; pass++) {
    const ctx = new Context(), errors = []; let records;
    try {
      await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
      await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, { maxDepth: 0 });
      const store = new MemoryStore(state), service = new TaskService(store);
      records = new InlineSessions(ctx, service, e => errors.push(e));
      if (!pass) {
        const root = await records.acquire('parent', { cwd: process.cwd() }); await root.release();
        await service.create('parent', { title: 'Inline record', goal: 'Keep the original result', tasks: [{ title: 'Design completed', mode: 'inline', complexity: 'medium' }] });
        const t = await service.start('parent', 'T-001'); await service.settle('parent', t.id, t.attempt.id, t.version, { status: 'completed', summary: 'Design saved; no rerun needed' });
      }
      const before = service.view('parent').plan.tasks['T-001'];
      records.kick(); await records.idle(); assert.deepEqual(errors, []);
      const plan = service.view('parent').plan, task = plan.tasks['T-001'];
      assert.equal(task.recordSession.created, true); assert.equal(task.status, 'completed'); assert.equal(task.version, before.version); assert.deepEqual(task.report, before.report); assert.equal(task.executionSessionId, 'parent');
      recordId ??= task.recordSession.id; assert.equal(task.recordSession.id, recordId);
      const session = ctx.sessions.get(recordId); assert.equal(session.header.parentSession, 'parent'); assert.equal(session.header.origin, 'subagent'); assert.equal(foldSubagentDescriptor(session.snapshotEvents()).mode, 'one-shot');
      assert.match(JSON.stringify(session.snapshotEvents()), /Design saved; no rerun needed/);
      const messageCount = () => session.snapshotEvents().filter(e => e.type === 'user/message').length;
      const count = messageCount(); firstCount ??= count; assert.equal(count, firstCount);
      if (model) { assert.equal(model.sessionTree(plan)[0].executionSessionId, recordId); assert.deepEqual(model.taskTarget(plan, task), { parentSessionId: 'parent', childSessionId: recordId, mode: 'one-shot' }); assert.equal(model.visibleTree(plan, { scope: 'local', sessionId: recordId })[0].id, task.id); }
      const parent = await ctx.sessionPersistence.open('parent', 'read'); const read = await parent.read(); await parent.close();
      assert.equal(read.events.filter(e => e.type === 'subagent/catalog' && e.data.childId === recordId).length, 1);
      assert.equal(ctx.agents.list().length, 0, 'Saving records must not start models or occupy delegation slots');
      records.kick(); await records.idle(); assert.equal(messageCount(), count);
      state = store.read();
    } finally { await records?.dispose(); await ctx.fiber.dispose(); }
  }
});

test('A failed record save never fakes creation or changes the completion result; retries reuse the reserved ID', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/inline-retry-'));
  const ctx = new Context(), errors = []; let records, originalFlush;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true }); await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, {});
    const bootstrap = new InlineSessions(ctx, new TaskService(new MemoryStore())); const root = await bootstrap.acquire('parent', { cwd: process.cwd() }); await root.release(); await bootstrap.dispose();
    const service = new TaskService(new MemoryStore()); await service.create('parent', { title: 'Completion record', goal: 'Must not rerun', tasks: [{ title: 'Item' }] });
    const t = await service.start('parent', 'T-001'); await service.settle('parent', t.id, t.attempt.id, t.version, { status: 'completed', summary: 'Actually completed' });
    records = new InlineSessions(ctx, service, e => errors.push(e));
    originalFlush = ctx.sessions.flush; let fail = true;
    ctx.sessions.flush = async session => { if (fail && session.header.origin === 'subagent') { fail = false; throw new Error('Simulated disk save failure'); } return originalFlush.call(ctx.sessions, session); };
    records.kick(); await records.idle();
    const failed = service.view('parent').plan.tasks[t.id]; assert.equal(failed.recordSession.created, false); assert.equal(failed.status, 'completed'); assert.match(failed.recordError, /disk save failure/); assert.equal(errors.length, 1);
    ctx.sessions.flush = originalFlush; records.kick(); await records.idle();
    const done = service.view('parent').plan.tasks[t.id]; assert.equal(done.recordSession.id, failed.recordSession.id); assert.equal(done.recordSession.created, true); assert.equal(done.recordError, undefined); assert.deepEqual(done.report, failed.report);
    assert.equal((await ctx.sessionPersistence.list()).length, 2);
  } finally { if (originalFlush) ctx.sessions.flush = originalFlush; await records?.dispose(); await ctx.fiber.dispose(); }
});

test('Real events persist automatically, failed tools and multi-line phase results survive cold reads, and duplicate events are not rewritten', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/journal-durability-'));
  const store = new MemoryStore(), service = new TaskService(store), errors = [];
  let recordId, firstMessages;
  for (let cycle = 0; cycle < 2; cycle++) {
    const ctx = new Context(); let records;
    try {
      await mountAgentLoopTestDependencies(ctx, { workingDirectory: true }); await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, {});
      records = new InlineSessions(ctx, service, e => errors.push(e));
      if (!cycle) {
        const parent = await records.acquire('parent', { cwd: process.cwd() });
        await service.create('parent', { title: 'Persistence check', goal: 'Real records stay readable after restart', tasks: [{ title: 'Validate import entry points' }] });
        await service.start('parent', 'T-001');
        parent.session.append('turn/start', { turn: 1 }); parent.session.append('step/start', { turn: 1, step: 1 });
        parent.session.append('request/header', { reason: 'initial', header: { config: { provider: 'fixture', model: 'durability' } } });
        parent.session.append('assistant/message', { turn: 1, step: 1, stream: [], message: createAssistantMessage({ source: { provider: 'fixture', model: 'durability' }, content: [{ type: 'text', text: 'Import entry points located; validating abnormal input.' }, { type: 'tool-call', id: 'validation', name: 'validate_import', arguments: '{"file":"sample.csv"}' }] }) }, { surfaceOp: 'append' });
        parent.session.append('tool/call', { turn: 1, step: 1, name: 'validate_import', callId: 'validation', arguments: '{"file":"sample.csv"}' });
        parent.session.append('tool/result', { turn: 1, step: 1, message: createToolResultMessage({ callId: 'validation', isError: true, content: [{ type: 'text', text: '{"error":"missing required column","missing":["title"]}' }] }) }, { surfaceOp: 'append' });
        const toolResult = parent.session.snapshotEvents().find(e => e.type === 'tool/result');
        records.capture(parent.session, toolResult); // Same source event redelivery is idempotent.
        parent.session.append('step/end', { turn: 1, step: 1 }); parent.session.append('turn/end', { turn: 1, reason: 'completed' });
        await records.progress('parent', 'T-001', '## Validation results\n\n| Sample | Result |\n| --- | --- |\n| sample.csv | Missing title |\n\nNext step: fill in the required columns and retry.', 'stage-validation');
        await records.idle(); recordId = service.view('parent').plan.tasks['T-001'].recordSession.id;
        firstMessages = ctx.sessions.get(recordId).snapshotEvents().filter(e => e.type === 'user/message').map(e => e.data);
        assert.equal(firstMessages.filter(m => m.source.record?.originSeq === toolResult.seq && m.source.record?.category === 'tool-result').length, 1);
        const modelCall = firstMessages.find(m => m.source.record?.category === 'model-call');
        assert.match(modelCall.content[0].text, /step 1\./); assert.doesNotMatch(JSON.stringify(firstMessages), /undefined/);
        const failure = firstMessages.find(m => m.source.record?.category === 'tool-result');
        assert.equal(failure.source.record.status, 'failed'); assert.equal(failure.source.record.tool, 'validate_import'); assert.ok(failure.source.record.durationMs >= 0);
        assert.equal(store.read().outbox.length, 0); assert.equal(ctx.agents.list().length, 0, 'Records add no extra model execution');
        await parent.release();
      } else {
        const persisted = await ctx.sessionPersistence.open(recordId, 'read');
        let messages;
        try { messages = (await persisted.read()).events.filter(e => e.type === 'user/message').map(e => e.data); } finally { await persisted.close(); }
        assert.deepEqual(messages, firstMessages, 'Cold reads lose neither bodies nor model/tool metadata');
        assert.match(JSON.stringify(messages), /Next step: fill in the required columns and retry/);
        records.kick(); await records.idle(); assert.deepEqual(errors, []);
        assert.deepEqual(ctx.sessions.get(recordId).snapshotEvents().filter(e => e.type === 'user/message').map(e => e.data), firstMessages, 'Recovery does not duplicate writes');
      }
    } finally { await records?.dispose(); await ctx.fiber.dispose(); }
  }
  assert.deepEqual(errors, []);
});

test('After a requirement change, late tool results never pollute the new execution; invalid progress is rejected and the new attempt can continue', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/journal-stale-'));
  const ctx = new Context(), service = new TaskService(new MemoryStore()), errors = []; let records;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true }); await ctx.plugin(Jsonl, { root: dir, compression: 'none' }); await ctx.plugin(Subagents, {});
    records = new InlineSessions(ctx, service, e => errors.push(e));
    const parent = await records.acquire('parent', { cwd: process.cwd() });
    await service.create('parent', { title: 'Version isolation', goal: 'Do not mix in old execution results', tasks: [{ title: 'Validation item' }] });
    const old = await service.start('parent', 'T-001'); await records.idle();
    parent.session.append('tool/call', { name: 'read_file', callId: 'stale', arguments: '{"path":"old.md"}' }); await records.idle();
    await service.update('parent', old.id, { instructions: 'Use the new document version' }, old.version);
    const live = await service.start('parent', old.id);
    parent.session.append('tool/result', { message: createToolResultMessage({ callId: 'stale', isError: false, content: [{ type: 'text', text: 'STALE_RESULT_MUST_NOT_ENTER_NEW_ATTEMPT' }] }) }, { surfaceOp: 'append' });
    for (const content of ['', '   ', 'x'.repeat(16001)]) assert.throws(() => records.progress('parent', live.id, content, 'invalid'), /non-empty text/);
    await records.progress('parent', live.id, 'New document version validated: 3 items passed.', 'current'); await records.idle();
    const task = service.view('parent').plan.tasks[live.id], messages = JSON.stringify(ctx.sessions.get(task.recordSession.id).snapshotEvents());
    assert.doesNotMatch(messages, /STALE_RESULT_MUST_NOT_ENTER_NEW_ATTEMPT/); assert.match(messages, /New document version validated/);
    assert.equal(task.version, old.version + 1); assert.equal(task.attempts, 2); assert.deepEqual(errors, []);
    await parent.release();
  } finally { await records?.dispose(); await ctx.fiber.dispose(); }
});
