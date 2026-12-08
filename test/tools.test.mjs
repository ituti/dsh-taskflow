import test from 'node:test';
import assert from 'node:assert/strict';
import { registerTools } from '../src/server/tools.mjs';
import { TaskService } from '../src/domain/task-service.mjs';
import { MemoryStore } from '../src/storage/task-store.mjs';

function fixture() {
  const service = new TaskService(new MemoryStore()), tools = new Map();
  registerTools({ tools: { register: tool => tools.set(tool.name, tool) } }, service, {});
  const exec = { agent: { session: { id: 'probe' } }, signal: new AbortController().signal };
  return { service, tools, call: (name, args) => tools.get(name).execute(args, exec) };
}

test('Tool schemas declare the task array, required title, and patch object; the model no longer receives untyped JSON fields', () => {
  const { tools } = fixture();
  for (const name of ['taskflow_plan', 'taskflow_add']) {
    const schema = tools.get(name).parameters.properties.tasks;
    assert.equal(schema.type, 'array'); assert.equal(schema.items.type, 'object');
    assert.deepEqual(schema.items.required, ['title']); assert.equal(schema.items.additionalProperties, false);
    assert.deepEqual(schema.items.properties.complexity.enum, ['low', 'medium', 'high']);
  }
  assert.equal(tools.get('taskflow_update').parameters.properties.patch.type, 'object');
});

test('Replays a Qoder session with string tasks: creation, addition, and string patch updates pass real defineTool validation', async () => {
  const { call, service } = fixture();
  await call('taskflow_plan', { title: 'probe plan', goal: 'probe', tasks: '[{"title": "probe task", "complexity": "low", "independent": false}]' });
  assert.equal(Object.keys(service.view('probe').plan.tasks).length, 1);
  await call('taskflow_add', { tasks: '[{"title":"Child","parentId":"T-001"}]' });
  await call('taskflow_update', { taskId: 'T-002', version: 1, patch: '{"title":"Adjusted child","parentId":null}' });
  const plan = service.view('probe').plan;
  assert.equal(plan.tasks['T-002'].title, 'Adjusted child'); assert.equal(plan.tasks['T-002'].parentId, null);
  await assert.rejects(call('taskflow_plan', { title: 'Overwrite', goal: 'x', tasks: [{ title: 'Must not overwrite' }] }), /plan already exists/);
  assert.equal(service.view('probe').plan.id, plan.id);
});

test('Malformed or multi-layer JSON, wrong field types, and unknown properties never reach the ledger', async () => {
  const { call, service } = fixture();
  for (const tasks of ['[', '"[]"', '{}', 'null', [], [{}], [{ title: 'x', independent: 'false' }], [{ title: 'x', unexpected: 1 }]]) {
    const before = service.store.read();
    await assert.rejects(call('taskflow_plan', { title: 'x', goal: 'x', tasks }));
    assert.deepEqual(service.store.read(), before);
  }
  await call('taskflow_plan', { title: 'Valid', goal: 'Valid', tasks: [{ title: 'Task' }] });
  for (const patch of ['[]', '"{}"', '{', { unknown: true }, {}]) {
    const before = service.store.read();
    await assert.rejects(call('taskflow_update', { taskId: 'T-001', version: 1, patch }));
    assert.deepEqual(service.store.read(), before);
  }
});
