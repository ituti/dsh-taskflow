import test from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm';
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit';
import { QuickReplies, parseReplies } from '../src/server/quick-replies.mjs';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';

const items = [1, 2, 3].map(i => ({ label: `Next step ${i}`, text: `Please handle item ${i}` }));
const message = text => createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] });
async function ready(replies, sid) { for (let i = 0; i < 100; i++) { const v = await replies.request(sid); if (v.phase !== 'generating') return v; await new Promise(r => setTimeout(r, 5)); } throw new Error('Suggestion timeout'); }

test('Suggestions strictly validate 3 to 5 model replies and reject duplicates, empty content, and unstructured output', () => {
  assert.deepEqual(parseReplies(JSON.stringify(items)), items);
  assert.deepEqual(parseReplies('```json\n' + JSON.stringify(items) + '\n```'), items);
  assert.deepEqual(parseReplies(JSON.stringify({ replies: items })), items);
  for (const v of [[], items.slice(1), [...items, ...items], [items[0], items[0], items[2]], [...items.slice(0, 2), { label: 'Empty', text: '' }]]) assert.throws(() => parseReplies(JSON.stringify(v)));
  assert.throws(() => parseReplies('This is the next step')); assert.throws(() => parseReplies(JSON.stringify([1, 2, 3])));
});

test('The real LLM auxiliary call dedupes per session and context, reads the current plan, writes no messages, and runs no tools', async () => {
  const ctx = new Context(), service = new TaskService(new MemoryStore()), calls = []; let replies, fail = false;
  try {
    await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
    const harness = await mountAgentLoopTestHarness(ctx);
    ctx.llm.registerAdapter(['recommend-fixture'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model }; }
      async *stream(options) {
        calls.push(options); if (fail) throw new Error('Simulated model failure');
        yield { type: 'block-end', index: 0, block: { type: 'text', text: JSON.stringify(items) } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      }
    }());
    const agent = await harness.create('parent', { provider: 'recommend-fixture', model: 'scripted' }, { cwd: process.cwd() });
    agent.session.append('user/message', message('Build document import and add failed-file checks.'), { surfaceOp: 'append' });
    await service.create('parent', { title: 'Document import', goal: 'Implement import', tasks: [{ title: 'File validation' }] });
    const originalEvents = agent.session.snapshotEvents(), originalLedger = service.store.read();
    replies = new QuickReplies(ctx, service);
    const first = await Promise.all([replies.request('parent'), replies.request('parent')]); assert.ok(first.every(v => ['generating', 'ready'].includes(v.phase)));
    assert.deepEqual((await ready(replies, 'parent')).items, items); assert.equal(calls.length, 1);
    for (let i = 0; i < 5; i++) await replies.request('parent'); assert.equal(calls.length, 1, 'Polling does not re-invoke the model');
    assert.equal(calls[0].purpose, 'taskflow.quick-replies'); assert.equal(calls[0].sessionId, 'parent'); assert.equal(calls[0].tools, undefined);
    assert.match(calls[0].messages[0].content[0].text, /File validation/); assert.match(calls[0].system, /3 to 5/);
    assert.deepEqual(agent.session.snapshotEvents(), originalEvents); assert.deepEqual(service.store.read(), originalLedger);
    agent.session.append('user/message', message('Add prompts for corrupted files.'), { surfaceOp: 'append' }); await ready(replies, 'parent'); assert.equal(calls.length, 2);
    const t = await service.start('parent', 'T-001'); await service.settle('parent', t.id, t.attempt.id, t.version, { status: 'completed', summary: 'Validation completed' });
    await ready(replies, 'parent'); assert.equal(calls.length, 3); assert.match(calls[2].messages[0].content[0].text, /completed/);
    fail = true; agent.session.append('user/message', message('Compile acceptance evidence.'), { surfaceOp: 'append' }); assert.equal((await ready(replies, 'parent')).phase, 'unavailable');
    const count = calls.length; await replies.request('parent'); await replies.request('parent'); assert.equal(calls.length, count, 'Failures are not retried without bound');
    fail = false; await replies.request('parent', true); assert.equal((await ready(replies, 'parent')).phase, 'ready'); assert.equal(calls.length, count + 1);
    assert.equal((await replies.request('missing')).phase, 'idle');
  } finally { await replies?.dispose(); await ctx.fiber.dispose(); }
});

test('Suggestion cancellation and session-switch isolation: late results never overwrite new content, busy sessions wait, and dispose cancels', async () => {
  const store = new MemoryStore(), service = new TaskService(store), gates = [], sessions = new Map();
  let seq = 0;
  const agent = { isRunning: false, options: { provider: 'fixture', model: 'model' }, session: { snapshotEvents: () => [{ type: 'user/message', data: message(`Question ${seq}`) }] } };
  sessions.set('main', agent);
  const ctx = { agents: { get: id => sessions.get(id) }, sessions: { get: () => null }, get: () => null, llm: { async *stream(options) {
    await new Promise((resolve, reject) => { gates.push(resolve); options.signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true }); });
    yield { type: 'block-end', block: { type: 'text', text: JSON.stringify(items) } }; yield { type: 'finish', reason: { kind: 'stop' } };
  } } };
  const replies = new QuickReplies(ctx, service);
  try {
    assert.equal((await replies.request('main')).phase, 'generating'); const first = replies.entries.get('main');
    seq++; await replies.request('main'); const second = replies.entries.get('main'); assert.notEqual(second, first);
    gates[0](); await first.work; assert.equal(replies.entries.get('main'), second); assert.equal(second.view.phase, 'generating');
    gates[1](); await second.work; assert.equal(second.view.phase, 'ready');
    sessions.set('other', { ...agent, session: { snapshotEvents: () => [{ type: 'user/message', data: message('Another task') }] } });
    await replies.request('other'); const other = replies.entries.get('other'); assert.notEqual(other, second);
    gates[2](); await other.work; assert.equal(second.view.phase, 'ready');
    agent.isRunning = true; assert.equal((await replies.request('main')).phase, 'busy'); agent.isRunning = false;
    await replies.request('main'); await replies.dispose(); assert.equal(replies.entries.size, 0);
    const disabled = new QuickReplies(ctx, service, false); assert.deepEqual(await disabled.request('main'), { phase: 'idle', items: [] }); await disabled.dispose();
  } finally { await replies.dispose(); }
});

test('Cold sessions restore the model route from native persisted events, close read handles, and do not reopen a cached session', async () => {
  let opened = 0, closed = 0;
  const service = new TaskService(new MemoryStore());
  const ctx = { agents: { get: () => null }, sessions: { get: () => null }, get: () => ({ stat: async sid => sid === 'cold', open: async (_sid, mode) => {
    assert.equal(mode, 'read'); opened++;
    return { read: async () => ({ events: [{ type: 'model/selection', data: { provider: 'saved', model: 'saved-model' } }, { type: 'user/message', data: message('Add document validation') }] }), close: async () => { closed++; } };
  } }), llm: { async *stream(options) {
    assert.equal(options.provider, 'saved'); assert.equal(options.model, 'saved-model');
    yield { type: 'block-end', block: { type: 'text', text: JSON.stringify(items) } }; yield { type: 'finish', reason: { kind: 'stop' } };
  } } };
  const replies = new QuickReplies(ctx, service);
  try { assert.equal((await ready(replies, 'cold')).phase, 'ready'); await replies.request('cold'); assert.equal(opened, 1); assert.equal(closed, 1); }
  finally { await replies.dispose(); }
});

test('Suggestions budget reasoning-model output, surface clear failure reasons with manual recovery, and leak no sensitive data from model errors', async () => {
  let kind = 'max-tokens', calls = 0;
  const ctx = { agents: { get: () => null }, sessions: { get: () => ({ snapshotEvents: () => [{ type: 'user/message', data: message('Continue development') }, { type: 'request/header', data: { header: { config: { provider: 'fixture', model: 'thinking' } } } }] }) }, llm: { async *stream(options) {
    calls++; assert.equal(options.provider, 'fixture'); assert.ok(options.maxTokens >= 4096);
    if (kind === 'stop') yield { type: 'block-end', block: { type: 'text', text: JSON.stringify(items) } };
    yield { type: 'finish', reason: { kind, failure: { code: 'INVALID_CREDENTIAL', message: 'sensitive-token-must-not-appear' } } };
  } } };
  const replies = new QuickReplies(ctx, new TaskService(new MemoryStore()));
  try {
    assert.equal((await ready(replies, 'main')).code, 'length'); const count = calls;
    await replies.request('main'); assert.equal(calls, count);
    kind = 'error'; await replies.request('main', true); const failed = await ready(replies, 'main'); assert.equal(failed.code, 'auth'); assert.doesNotMatch(JSON.stringify(failed), /sensitive-token/);
    kind = 'stop'; await replies.request('main', true); assert.equal((await ready(replies, 'main')).phase, 'ready');
    ctx.sessions.get = () => { throw new Error('disk-read-private-detail'); };
    const unavailable = await replies.request('main'); assert.equal(unavailable.code, 'source'); assert.doesNotMatch(JSON.stringify(unavailable), /private-detail/);
  } finally { await replies.dispose(); }
});
