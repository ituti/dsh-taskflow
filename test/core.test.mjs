import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { FileStore, MemoryStore } from '../src/storage/task-store.mjs';
import { TaskService } from '../src/domain/task-service.mjs';
import { TaskRuntime } from '../src/application/task-runtime.mjs';
import { visibleTree, sessionTree } from '../src/client/model.mjs';

const make = (options = {}) => new TaskService(new MemoryStore(), options);
const plan = (s, tasks) => s.create('main', { title: 'Knowledge base upgrade', goal: 'Implement import and retrieval', tasks });
const task = (title, extra = {}) => ({ title, ...extra });
const until = async (fn, timeout = 3000) => { const end = Date.now() + timeout; while (!fn()) { if (Date.now() > end) throw new Error('Condition timed out'); await new Promise(r => setTimeout(r, 5)); } };
const finish = (s, sid, t, summary = 'Actual result saved') => s.settle(sid, t.id, t.attempt.id, t.version, { status: 'completed', summary });

test('Does not notify the parent while a child result is unpersisted; after a successful retry only the completion summary is sent', async () => {
  const s = make(); await plan(s, [task('Inline result')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t, 'Final result');
  const order = []; let durable = false;
  const runtime = new TaskRuntime(s, { recordResult: async () => { order.push('save'); return durable; }, notify: async notice => { order.push('notify'); assert.equal(notice.report.summary, 'Final result'); return true; } });
  try {
    await runtime.deliver(); assert.deepEqual(order, ['save']); assert.equal(s.store.read().outbox[0].delivered, false);
    durable = true; await runtime.deliver(); assert.deepEqual(order, ['save', 'save', 'notify']); assert.equal(s.store.read().outbox[0].delivered, true);
    await runtime.deliver(); assert.equal(order.length, 3);
  } finally { await runtime.dispose(); }
});

test('The persistent plan survives turns and cannot be overwritten by a second plan', async () => {
  const s = make(); await plan(s, [task('Analysis'), task('Implementation')]); const initial = s.view('main');
  for (let i = 0; i < 20; i++) assert.deepEqual(s.view('main'), initial);
  await assert.rejects(plan(s, [task('Overwrite')]), { code: 'exists' }); assert.deepEqual(s.view('main'), initial);
});
test('Low-complexity inline items and high-complexity independent items are delegated on demand', async () => {
  const s = make(); await plan(s, [task('Lightweight'), task('Complex', { complexity: 'high', independent: true })]);
  const tasks = Object.values(s.view('main').plan.tasks); assert.equal(tasks[0].mode, 'inline'); assert.equal(tasks[1].mode, 'delegate');
});
test('Stable IDs: renaming creates no duplicate node and does not affect siblings', async () => {
  const s = make(); await plan(s, [task('Old name'), task('Sibling')]); const sibling = s.view('main').plan.tasks['T-002'];
  const updated = await s.update('main', 'T-001', { title: 'New name' }, 1); assert.equal(updated.id, 'T-001'); assert.equal(updated.version, 2); assert.deepEqual(s.view('main').plan.tasks['T-002'], sibling);
});
test('Adding under the current task and by ID or name from the main session preserves ownership', async () => {
  const s = make(); await plan(s, [task('Current'), task('Target')]); await s.start('main', 'T-001');
  const [a] = await s.add('main', [task('Default child')]); const [b] = await s.add('main', [task('Explicit child')], 'T-002'); const [c] = await s.add('main', [task('Named child')], 'Target');
  assert.equal(a.parentId, 'T-001'); assert.equal(b.parentId, 'T-002'); assert.equal(c.parentId, 'T-002');
});
test('Ambiguous names, unknown parents, and cycles are never silently reattached; transactions roll back', async () => {
  const s = make(); await plan(s, [task('Duplicate'), task('Duplicate')]); const before = s.view('main');
  await assert.rejects(s.add('main', [task('Error')], 'Duplicate'), { code: 'ambiguous' });
  await assert.rejects(s.add('main', [task('Error')], 'T-999'), { code: 'not-found' });
  await assert.rejects(s.update('main', 'T-001', { parentId: 'T-001' }, 1), { code: 'cycle' }); assert.deepEqual(s.view('main'), before);
});
test('Dependency graph validation and execution order; cancellation does not satisfy a dependency', async () => {
  const s = make(); await assert.rejects(plan(s, [task('a', { ref: 'a', dependsOn: ['b'] }), task('b', { ref: 'b', dependsOn: ['a'] })]), { code: 'cycle' });
  await plan(s, [task('a', { ref: 'a' }), task('b', { dependsOn: ['a'] })]); await assert.rejects(s.start('main', 'T-002'), { code: 'dependency' });
  await s.cancel('main', 'T-001', 1); await assert.rejects(s.start('main', 'T-002'), { code: 'dependency' });
});
test('Changing requirements blocks old versions and old execution results', async () => {
  const s = make(); await plan(s, [task('Implementation')]); const old = await s.start('main', 'T-001'); await s.update('main', 'T-001', { instructions: 'Add PDF support' }, 1);
  await assert.rejects(finish(s, 'main', old), { code: 'stale' }); const next = await s.start('main', 'T-001'); assert.notEqual(old.attempt.id, next.attempt.id); await finish(s, 'main', next); assert.equal(s.view('main').plan.tasks['T-001'].status, 'completed');
});
test('Completion checks the item off with no parent approval; notice events are idempotent', async () => {
  const s = make(); await plan(s, [task('Implementation')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t); await finish(s, 'main', t);
  assert.equal(s.view('main').plan.tasks[t.id].status, 'completed'); assert.equal(s.store.read().outbox.length, 1); assert.equal(s.store.read().outbox[0].targetSessionId, 'main');
});
test('Adding under a completed task reopens ancestors while keeping historical reports', async () => {
  const s = make(); await plan(s, [task('Parent item', { ref: 'p' }), task('Child item', { parentId: 'p' })]); const parent = await s.start('main', 'T-001'); const t = await s.start('main', 'T-002'); await finish(s, 'main', t); await finish(s, 'main', parent);
  await s.add('main', [task('Addition')], 'T-002'); const p = s.view('main').plan; assert.equal(p.tasks['T-001'].status, 'pending'); assert.equal(p.tasks['T-002'].status, 'pending'); assert.ok(p.tasks['T-001'].report); assert.equal(p.tasks['T-002'].version, 2);
});
test('Unfinished children block premature parent completion; failure and pause never show as complete', async () => {
  const s = make(); await plan(s, [task('Parent item', { ref: 'p' }), task('Child item', { parentId: 'p' })]); const t = await s.start('main', 'T-001'); await assert.rejects(finish(s, 'main', t), { code: 'children' }); assert.equal(s.view('main').plan.tasks[t.id].status, 'running');
});
test('Cancelling removes the whole subtree, keeps history, and rejects late results', async () => {
  const s = make(); await plan(s, [task('Parent', { ref: 'p' }), task('Child', { parentId: 'p' })]); await s.start('main', 'T-001'); const t = await s.start('main', 'T-002'); await s.cancel('main', 'T-001', 1); await assert.rejects(finish(s, 'main', t), { code: 'stale' }); assert.equal(Object.values(s.view('main').plan.tasks).filter(t => t.status === 'cancelled').length, 2);
});
test('A child session can modify only its own subtree, never siblings or main-session tasks', async () => {
  const s = make(); const p = await plan(s, [task('Delegated', { mode: 'delegate' }), task('Sibling')]); const t = await s.start('main', 'T-001'); await s.bind(p.id, t.id, t.attempt.id, 'child');
  const [added] = await s.add('child', [task('Grandchild item')]); assert.equal(added.parentId, t.id);
  await assert.rejects(s.update('child', 'T-002', { title: 'Privilege escalation' }, 1), { code: 'forbidden' });
});
test('Concurrent additions lose no tasks and version conflicts are rejected explicitly', async () => {
  const s = make(); await plan(s, [task('Main item')]); await Promise.all(Array.from({ length: 12 }, (_, n) => s.add('main', [task(`Child item ${n}`)], 'T-001'))); assert.equal(Object.keys(s.view('main').plan.tasks).length, 13);
  await assert.rejects(s.add('main', [task('Expired')], 'T-001', 1), { code: 'stale' });
});
test('The tool view is closed by default, saved per session, and rejects non-HTTP addresses', async () => {
  const s = make(); await plan(s, [task('Task')]); assert.equal(s.view('main').tool, null); await s.openView('main', { kind: 'browser', url: 'https://example.com' }); assert.equal(s.view('main').tool.open, true); await s.closeView('main'); assert.equal(s.view('main').tool.open, false); assert.equal(s.view('main').tool.url, 'https://example.com');
  await assert.rejects(s.openView('main', { kind: 'browser', url: 'javascript:alert(1)' }), { code: 'invalid' });
});
test('Hierarchy filtering keeps ancestors and adds no category or phase grouping', async () => {
  const s = make(); await plan(s, [task('Parent', { ref: 'p' }), task('Child', { parentId: 'p' })]); await s.start('main', 'T-001'); const t = await s.start('main', 'T-002'); await finish(s, 'main', t); const tree = visibleTree(s.view('main').plan, { filter: 'completed' }); assert.equal(tree[0].id, 'T-001'); assert.equal(tree[0].children[0].id, 'T-002');
});
test('Cold recovery of the file ledger keeps IDs and notices; interrupted executions are not auto-started again', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/store-'));
  let store = await new FileStore(dir).init(); let s = new TaskService(store); await plan(s, [task('Completed'), task('Interrupted')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t); await s.start('main', 'T-002'); await store.close();
  store = await new FileStore(dir).init(); s = new TaskService(store); await s.recover(); assert.equal(s.view('main').plan.tasks['T-001'].status, 'completed'); assert.equal(s.view('main').plan.tasks['T-002'].status, 'paused'); assert.equal(store.read().outbox.length, 1); await store.close();
});
test('Corrupt state is not cleared and a second writer is rejected', async () => {
  await mkdir('.local/tests', { recursive: true }); const dir = await mkdtemp(join(process.cwd(), '.local/tests/corrupt-')); const store = await new FileStore(dir).init(); await assert.rejects(new FileStore(dir).init(), /active writer/); await store.close();
  await writeFile(join(dir, 'taskflow.json'), '{bad'); await assert.rejects(new FileStore(dir).init(), /preserved/); assert.equal(await readFile(join(dir, 'taskflow.json'), 'utf8'), '{bad');
});
test('The real queue completes items one by one; notices do not wait for siblings, and failed redelivery does not re-execute', async () => {
  const s = make({ maxConcurrent: 1 }); await plan(s, [task('One', { mode: 'delegate' }), task('Two', { mode: 'delegate' })]);
  const starts = [], notifications = []; let settleFirst;
  const runtime = new TaskRuntime(s, { agent: () => ({}), start: async r => { starts.push(r); return { childId: r.childId, result: starts.length === 1 ? new Promise(resolve => { settleFirst = resolve; }) : new Promise(resolve => { r.signal.addEventListener('abort', () => resolve({ stopReason: 'cancelled' }), { once: true }); }), dispose: async () => {} }; }, notify: async n => { notifications.push(n.id); return true; } });
  try { await s.start('main', 'T-001'); await s.start('main', 'T-002'); await until(() => starts.length === 1); settleFirst({ stopReason: 'completed', structured: { status: 'completed', summary: 'First item completed' } }); await until(() => notifications.length === 1 && starts.length === 2); assert.equal(s.view('main').plan.tasks['T-001'].status, 'completed'); assert.equal(s.view('main').plan.tasks['T-002'].status, 'running'); await runtime.deliver(); assert.equal(notifications.length, 1); }
  finally { await runtime.dispose(); }
});
test('Recursive scheduling: with concurrency 1 the parent waits to release its slot, and grandchildren notify only their direct parent', async () => {
  const s = make({ maxConcurrent: 1, maxDepth: 2 }); await plan(s, [task('Parent session item', { mode: 'delegate' })]); const agents = new Map([['main', {}]]), notices = []; let runtime;
  runtime = new TaskRuntime(s, { agent: id => agents.get(id), notify: async n => { notices.push(n.targetSessionId); return true; }, start: async r => {
    agents.set(r.childId, {});
    const result = (async () => { const view = s.view(r.childId), own = view.currentTaskId;
      if (own === 'T-001') { const [grandchild] = await s.add(r.childId, [task('Grandchild task', { mode: 'delegate' })]); await s.start(r.childId, grandchild.id); const replies = await runtime.wait(r.childId, own, r.signal); assert.equal(replies[0].status, 'completed'); assert.deepEqual(notices, [r.childId]); }
      return { stopReason: 'completed', structured: { status: 'completed', summary: 'Work completed' } };
    })(); return { childId: r.childId, result, dispose: async () => {} };
  } });
  try { await s.start('main', 'T-001'); await until(() => s.view('main').plan.tasks['T-001'].status === 'completed'); await until(() => notices.length === 2); assert.equal(notices[1], 'main'); }
  finally { await runtime.dispose(); }
});

test('At the depth limit items switch to inline immediately instead of queuing an item that can never run', async () => {
  const s = make({ maxDepth: 0 }); await plan(s, [task('Complex item', { mode: 'delegate' })]);
  const t = await s.start('main', 'T-001'); assert.equal(t.mode, 'inline'); assert.equal(t.status, 'running'); assert.equal(t.executionSessionId, 'main');
});

test('An inline task can complete its own simple children, after which focus returns to the parent', async () => {
  const s = make(); await plan(s, [task('Layer integration')]); await s.start('main', 'T-001'); const [child] = await s.add('main', [task('Simple check')]);
  const t = await s.start('main', child.id); await finish(s, 'main', t); assert.equal(s.view('main').currentTaskId, 'T-001');
  await finish(s, 'main', s.view('main').plan.tasks['T-001']);
});

test('Waiting returns not-yet-started items so the model never awaits its own pending inline work', async () => {
  const s = make(); await plan(s, [task('Parent'), task('Child', { parentId: 'T-001' })]); await s.start('main', 'T-001');
  const runtime = new TaskRuntime(s, { agent: () => ({}), notify: () => true });
  try { const reports = await Promise.race([runtime.wait('main', 'T-001'), new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('deadlock')), 500); timer.unref(); })]); assert.equal(reports[0].status, 'pending'); assert.equal(s.view('main').plan.tasks['T-001'].status, 'running'); }
  finally { await runtime.dispose(); }
});

test('An undelivered completion notice is voided by a requirement change and never reports stale completion to the parent', async () => {
  const s = make(); await plan(s, [task('Needs update')]); const t = await s.start('main', 'T-001'); await finish(s, 'main', t); await s.update('main', t.id, { instructions: 'New requirements' }, 1);
  const notices = [], runtime = new TaskRuntime(s, { agent: () => ({}), notify: n => { notices.push(n); return true; } });
  try { await runtime.deliver(); assert.equal(notices.length, 0); assert.equal(s.store.read().outbox[0].superseded, true); }
  finally { await runtime.dispose(); }
});

test('Sibling reordering keeps stable IDs, versions, and execution state, and rejects stale reorders', async () => {
  const s = make(); await plan(s, [task('One'), task('Two')]); const before = s.view('main').plan;
  await s.reorder('main', 'T-002', -1, before.version); const p = s.view('main').plan;
  assert.deepEqual(Object.keys(p.tasks), ['T-002', 'T-001']); assert.deepEqual(p.tasks['T-002'], before.tasks['T-002']);
  await assert.rejects(s.reorder('main', 'T-001', -1, before.version), { code: 'stale' });
});

test('A grandchild cannot be smuggled onto the main session before its delegated parent runs', async () => {
  const s = make(); await plan(s, [task('Parent', { ref: 'p', mode: 'delegate' }), task('Grandchild', { parentId: 'p', mode: 'delegate' })]);
  await assert.rejects(s.start('main', 'T-002'), { code: 'owner' }); assert.equal(s.view('main').plan.tasks['T-002'].status, 'pending');
});


test('High-complexity independent items from older plans delegate on start, but still run inline at the depth limit', async () => {
  const s = make(); await plan(s, [task('Complex', { complexity: 'high', independent: true, mode: 'inline' })]);
  assert.equal(s.view('main').plan.tasks['T-001'].mode, 'delegate');
  await s.store.transaction(state => { state.plans[state.sessions.main].tasks['T-001'].mode = 'inline'; });
  assert.equal((await s.start('main', 'T-001')).mode, 'delegate');
  const capped = make({ maxDepth: 0 }); await plan(capped, [task('Complex', { complexity: 'high', independent: true })]);
  const result = await capped.start('main', 'T-001'); assert.equal(result.mode, 'inline'); assert.match(result.executionReason, /depth limit/);
});
test('The session tree shows only created sessions, and retries keep real historical parent-child addresses', async () => {
  const s = make(); const p = await plan(s, [task('Parent', { ref: 'p', mode: 'delegate' }), task('Grandchild', { parentId: 'p', mode: 'delegate' })]);
  let parent = await s.start('main', 'T-001'); await s.bind(p.id, parent.id, parent.attempt.id, 'old-child');
  assert.equal(sessionTree(s.view('main').plan).length, 0, 'Reserved IDs that never activated show no phantom session');
  await s.activationReady(p.id, parent.id, parent.attempt.id);
  const grand = await s.start('old-child', 'T-002'); await s.bind(p.id, grand.id, grand.attempt.id, 'old-grand'); await s.activationReady(p.id, grand.id, grand.attempt.id);
  await s.settle('old-grand', grand.id, grand.attempt.id, grand.version, { status: 'blocked', summary: 'Missing input' }, true);
  await s.settle('old-child', parent.id, parent.attempt.id, parent.version, { status: 'blocked', summary: 'Waiting for child input' }, true);
  parent = await s.start('main', parent.id); await s.bind(p.id, parent.id, parent.attempt.id, 'new-child'); await s.activationReady(p.id, parent.id, parent.attempt.id);
  const tree = sessionTree(s.view('main').plan), old = tree.find(t => t.executionSessionId === 'old-child');
  assert.equal(tree.length, 2); assert.equal(old.children[0].executionSessionId, 'old-grand'); assert.equal(old.children[0].target.parentSessionId, 'old-child');
  const retry = await s.start('new-child', 'T-002'); await s.bind(p.id, retry.id, retry.attempt.id, 'new-grand'); await s.activationReady(p.id, retry.id, retry.attempt.id);
  const latest = sessionTree(s.view('main').plan);
  assert.equal(latest.find(t => t.executionSessionId === 'old-child').children[0].executionSessionId, 'old-grand');
  assert.equal(latest.find(t => t.executionSessionId === 'new-child').children[0].executionSessionId, 'new-grand');
});
