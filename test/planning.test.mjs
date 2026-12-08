import test from 'node:test';
import assert from 'node:assert/strict';
import { PlanningCheck } from '../src/server/planning-check.mjs';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';

test('Planning checks are isolated per session and turn: judge before executing, pause on questions, no retries after cancel, existing plans untouched', async () => {
  const service = new TaskService(new MemoryStore()), check = new PlanningCheck(service);
  const steering = [], agent = { session: { id: 'main' }, steer: m => steering.push(m) }, other = { session: { id: 'other' } };
  const user = [{ source: { kind: 'user' } }];
  assert.equal(check.enter(other, 1, [{ source: { kind: 'system' } }]), null);
  check.enter(agent, 1, user);
  assert.match(check.guard({ agent, name: 'write' }), /No task checklist yet/);
  check.assess(agent, false, 'Just a short question');
  assert.equal(check.guard({ agent, name: 'write' }), undefined);
  check.stopping(agent, 1); assert.equal(steering.length, 0);
  check.enter(agent, 2, user); check.assess(agent, true, 'Involves independent steps');
  assert.match(check.guard({ agent, name: 'write' }), /No task checklist yet/);
  check.stopping(agent, 2, { aborted: true }); assert.equal(steering.length, 0);
  assert.equal(check.guard({ agent, name: 'ask_user_question' }), undefined);
  check.stopping(agent, 2); assert.equal(steering.length, 0);
  check.enter(agent, 2, []);
  assert.equal(check.view('main').phase, 'assessing', 'Planning checks resume after the question settles');
  check.enter(agent, 3, user); check.stopping(agent, 3); assert.equal(steering.length, 1);
  await service.create('main', { title: 'Valid', goal: 'Actual goal', tasks: [{ title: 'To-do' }] });
  const before = service.store.read(); check.stopping(agent, 3);
  assert.equal(steering.length, 1); assert.equal(check.view('main'), null); assert.deepEqual(service.store.read(), before);
  check.forget(agent); assert.equal(check.states.has(agent), false);
});

test('Planning checks allow at most two end-of-turn retries and four planning steps, and do not gate when auto-planning is disabled', () => {
  const service = new TaskService(new MemoryStore()), check = new PlanningCheck(service);
  const steering = [], agent = { session: { id: 'main' }, steer: m => steering.push(m) };
  const user = [{ source: { kind: 'user' } }];
  for (let i = 0; i < 10; i++) { check.enter(agent, 1, user); check.stopping(agent, 1); }
  assert.equal(steering.length, 2); assert.equal(check.view('main').phase, 'blocked');
  assert.match(check.view('main').message, /automatic retries have stopped/);
  const disabled = new PlanningCheck(service, false);
  assert.equal(disabled.enter(agent, 2, user), null);
  assert.equal(disabled.guard({ agent, name: 'write' }), undefined);
  disabled.stopping(agent, 2); assert.equal(disabled.view('main'), null);
});

test('With an existing plan every medium- or high-complexity item is still judged; judgments persist and expire on requirement changes', async () => {
  const store = new MemoryStore(), service = new TaskService(store), check = new PlanningCheck(service);
  const agent = { session: { id: 'main' }, steer() {} };
  await service.create('main', { title: 'Pre-execution decomposition', goal: 'Recursive on demand', tasks: [{ title: 'Complex entry point', complexity: 'medium' }] });
  await service.start('main', 'T-001'); check.enter(agent, 1, []);
  assert.equal(check.view('main').taskId, 'T-001'); assert.match(check.guard({ agent, name: 'write' }), /Before executing/);
  assert.equal(check.guard({ agent, name: 'taskflow_add' }), undefined);
  await check.assess(agent, true, 'The entry point contains several independently acceptable features', 'T-001');
  assert.match(check.guard({ agent, name: 'write' }), /Before executing/, 'Claiming a split is needed without recording it must not allow direct execution');
  await service.add('main', [{ title: 'Form handling', complexity: 'medium' }], 'T-001');
  assert.equal(check.guard({ agent, name: 'write' }), undefined);
  await service.start('main', 'T-002'); check.enter(agent, 1, []);
  assert.equal(check.view('main').taskId, 'T-002', 'Child items likewise need a fresh judgment');
  await check.assess(agent, false, 'Only one input-validation action, so it can be completed directly', 'T-002');
  const restored = new PlanningCheck(new TaskService(new MemoryStore(store.read())));
  assert.equal(restored.taskToAssess(agent), null, 'Reloading does not re-judge the same version');
  const task = service.view('main').plan.tasks['T-002'];
  await service.update('main', task.id, { instructions: 'Add file upload and retry capability' }, task.version); await service.start('main', task.id);
  assert.equal(check.taskToAssess(agent).id, 'T-002', 'New requirements trigger a fresh judgment');
  await assert.rejects(service.assessDecomposition('unrelated', 'T-001', false, 'Unauthorized judgment'), /has no task plan yet/);
});

test('Non-converging decomposition judgments retry a bounded number of times and save the inline item as a resumable blocked state', async () => {
  const service = new TaskService(new MemoryStore()), check = new PlanningCheck(service), notices = [];
  const agent = { session: { id: 'main' }, steer: m => notices.push(m) };
  await service.create('main', { title: 'Bounded judgment', goal: 'Avoid showing a permanent in-progress state', tasks: [{ title: 'Entry implementation', complexity: 'medium' }] });
  const original = await service.start('main', 'T-001');
  for (let i = 0; i < 6; i++) { check.enter(agent, 1, []); check.stopping(agent, 1); }
  assert.equal(notices.length, 2); assert.equal(check.view('main').phase, 'blocked');
  await check.pauseBlocked(agent); const task = service.view('main').plan.tasks['T-001'];
  assert.equal(task.status, 'blocked'); assert.match(task.report.summary, /decomposition decision for T-001 was not completed/);
  const retry = await service.start('main', task.id); assert.notEqual(retry.attempt.id, original.attempt.id);
  check.enter(agent, 2, []); assert.equal(check.view('main').phase, 'assessing');
});
