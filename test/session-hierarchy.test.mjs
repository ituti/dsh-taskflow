import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';
import { TaskRuntime } from '../src/application/task-runtime.mjs';
import { sessionTree, sessionPath, executionLabel, taskTarget } from '../src/client/model.mjs';

test('Independent import-development phases are sibling dependencies; T002/T005/T006 can all be created under the main session', async () => {
  const service = new TaskService(new MemoryStore()), calls = [], notifications = [];
  const stages = ['Survey', 'Design and interface contract', 'File validation', 'Import and save', 'User entry point', 'End-to-end verification'];
  const plan = await service.create('main', { title: 'Import development', goal: 'Implement and verify', tasks: stages.map((title, i) => ({ title, ref: `stage${i}`, parentId: null, dependsOn: i ? [`stage${i - 1}`] : [], complexity: 'medium', independent: true, mode: 'delegate' })) });
  const runtime = new TaskRuntime(service, { agent: id => ({ session: { id } }), notify: n => { notifications.push(n); return true; }, start: async r => { calls.push(r); return { childId: r.childId, result: Promise.resolve({ stopReason: 'completed', structured: { status: 'completed', summary: 'Fixed response completed' } }), dispose: async () => {} }; } });
  try {
    for (const id of Object.keys(plan.tasks)) {
      await service.start('main', id);
      const deadline = Date.now() + 3000;
      while (service.view('main').plan.tasks[id].status !== 'completed') { assert.ok(Date.now() < deadline, 'Scheduling timed out'); await new Promise(resolve => setTimeout(resolve, 5)); }
    }
    const current = service.view('main').plan;
    assert.equal(calls.length, 6); assert.ok(calls.every(r => r.parent.session.id === 'main'));
    assert.equal(sessionTree(current).length, 6);
    for (const id of ['T-002', 'T-005', 'T-006']) assert.equal(current.tasks[id].executionParentSessionId, 'main');
    await runtime.deliver(); assert.equal(notifications.length, 6); assert.ok(notifications.every(n => n.targetSessionId === 'main'));
  } finally { await runtime.dispose(); }
});

test('A parent-child and prerequisite-dependency conflict suggests making the tasks siblings, and failures never touch the plan', async () => {
  const service = new TaskService(new MemoryStore()), before = service.store.read();
  await assert.rejects(service.create('main', { title: 'Import', goal: 'Verify', tasks: [{ ref: 'survey', title: 'Survey' }, { title: 'Design', parentId: 'survey', dependsOn: ['survey'] }] }), /parentId.*dependsOn.*sibling/);
  assert.deepEqual(service.store.read(), before);
});

test('Replays a historical plan mixing inline and delegated tasks: no phantom sessions, real ownership shown, and back to parent session', () => {
  const plan = { rootSessionId: 'main', title: 'Import development', tasks: {} };
  const add = (id, title, parentId, mode, sid, parentSid) => { plan.tasks[id] = { id, title, parentId, mode, status: 'completed', executionSessionId: sid, executionParentSessionId: parentSid, executionCreated: true }; };
  add('T-001', 'Survey', null, 'delegate', 'survey', 'main');
  add('T-002', 'Design', 'T-001', 'inline', 'survey');
  add('T-003', 'Validation', 'T-002', 'delegate', 'validation', 'survey');
  add('T-004', 'Save', 'T-002', 'delegate', 'saving', 'survey');
  add('T-005', 'Entry', 'T-004', 'inline', 'saving');
  add('T-006', 'Verify', 'T-005', 'inline', 'saving');
  const before = structuredClone(plan), tree = sessionTree(plan);
  assert.equal(tree.length, 1); assert.deepEqual(tree[0].children.map(t => t.id), ['T-003', 'T-004']);
  assert.deepEqual(sessionPath(plan, 'saving').map(t => t.sessionId), ['main', 'survey', 'saving']);
  assert.equal(executionLabel(plan, plan.tasks['T-002'], 'main'), 'Executed in the T-001 session');
  assert.equal(executionLabel(plan, plan.tasks['T-005'], 'main'), 'Executed in the T-004 session');
  assert.equal(executionLabel(plan, plan.tasks['T-006'], 'saving'), 'Executed in this session');
  assert.deepEqual(taskTarget(plan, plan.tasks['T-006']), { parentSessionId: 'survey', childSessionId: 'saving', mode: 'unknown' });
  assert.deepEqual(plan, before);
});
