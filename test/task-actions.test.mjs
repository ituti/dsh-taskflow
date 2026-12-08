import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';
import { TaskActions } from '../src/server/task-actions.mjs';

const fixture = async () => {
  const service = new TaskService(new MemoryStore());
  await service.create('main', { title: 'Resume execution', goal: 'Continue existing items', tasks: [{ title: 'Parent task', ref: 'p', mode: 'delegate' }, { title: 'To resume', parentId: 'p' }, { title: 'Other root task' }] });
  const parent = await service.start('main', 'T-001'); await service.bind(service.view('main').plan.id, parent.id, parent.attempt.id, 'child');
  await service.settle('child', parent.id, parent.attempt.id, parent.version, { status: 'blocked', summary: 'Missing access method' }, true);
  return service;
};
test('A continue request resumes the cold main session, keeps the blocked state, and concurrent or persistence-failed retries never double-queue', async () => {
  const s = await fixture(), inbox = { nextStep: [], nextTurn: [] }; let wakes = 0, resumes = 0, flushes = 0, disposed = 0, live;
  const agent = { inbox, session: { snapshotEvents: () => [] }, followup: message => { wakes++; inbox.nextTurn.push(message); } };
  const ctx = { agents: { get: () => live, resume: async options => { resumes++; assert.equal(options.resumeSessionId, 'main'); await new Promise(r => setTimeout(r, 10)); live = agent; return { agent, dispose: async () => { disposed++; } }; } }, sessions: { flush: async () => ++flushes > 1 } };
  const actions = new TaskActions(ctx, s);
  const first = actions.resume('child', 'T-002', 1), duplicate = actions.resume('child', 'T-002', 1);
  await assert.rejects(first, /not persisted/); await assert.rejects(duplicate, /not persisted/);
  const accepted = await actions.resume('child', 'T-002', 1);
  assert.equal(accepted.accepted, true); assert.equal(accepted.sessionId, 'main'); assert.equal(resumes, 1); assert.equal(wakes, 1);
  assert.match(inbox.nextTurn[0].content[0].text, /T-001\(blocked,delegate\)/);
  assert.equal(s.view('main').plan.tasks['T-001'].status, 'blocked', 'Submitting an instruction never fakes execution status');
  assert.equal(s.view('main').plan.tasks['T-002'].status, 'pending');
  assert.throws(() => actions.resume('child', 'T-003', 1), { code: 'forbidden' });
  assert.throws(() => actions.resume('main', 'T-002', 9), { code: 'stale' });
  await actions.dispose(); assert.equal(disposed, 1);
});
test('A failed resume reports to the caller, creates no ghost execution, and loses no original report', async () => {
  const s = await fixture(), before = s.view('main');
  const actions = new TaskActions({ agents: { get: () => undefined, resume: async () => { throw new Error('Cannot read the session'); } } }, s);
  await assert.rejects(actions.resume('main', 'T-002', 1), /Cannot read the session/);
  assert.deepEqual(s.view('main'), before); await actions.dispose();
});
