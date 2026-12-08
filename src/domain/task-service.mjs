import { randomUUID } from 'node:crypto';
import { normalizeDocuments } from './tool-view.mjs';

const terminal = task => ['completed', 'cancelled'].includes(task.status);
export class TaskflowError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (code, message) => { throw new TaskflowError(code, message); };
const text = (value, label, max = 16000) => { if (typeof value !== 'string' || !value.trim() || value.length > max) fail('invalid', `${label} must be non-empty text (at most ${max} characters)`); return value.trim(); };
export const children = (plan, id) => Object.values(plan.tasks).filter(t => t.parentId === id);
export function descendants(plan, id) { return children(plan, id).flatMap(t => [t, ...descendants(plan, t.id)]); }
export function resolveTask(plan, ref) {
  if (Object.hasOwn(plan.tasks, ref)) return plan.tasks[ref];
  const found = Object.values(plan.tasks).filter(t => t.title === ref);
  if (found.length !== 1) fail(found.length ? 'ambiguous' : 'not-found', found.length ? 'Duplicate task names; use the task ID' : `Task not found: ${ref}`);
  return found[0];
}
export function sessionPlan(state, sessionId) { return Object.hasOwn(state.sessions, sessionId) ? state.plans[state.sessions[sessionId]] : undefined; }
export function ownerOf(plan, task) { const parent = plan.tasks[task.parentId]; return parent ? parent.mode === 'delegate' && parent.executionSessionId ? parent.executionSessionId : ownerOf(plan, parent) : plan.rootSessionId; }
export function recordParentOf(plan, task) {
  const parent = plan.tasks[task.parentId];
  if (!parent) return plan.rootSessionId;
  // A completed result belongs to the attempt that actually produced it.
  // Parent retries must not duplicate/reparent that successful history.
  const original = task.recordSession?.created && task.recordSession.parentSessionId;
  if (terminal(task) && original && (parent.sessionHistory?.some(h => h.sessionId === original) || parent.recordHistory?.some(h => h.id === original))) return original;
  if (parent.mode === 'inline') return parent.recordSession?.created ? parent.recordSession.id : null;
  return parent.executionSessionId && parent.executionCreated !== false ? parent.executionSessionId : null;
}
export function currentTask(plan, sid) {
  const record = Object.values(plan.tasks).find(t => t.recordSession?.id === sid || t.recordHistory?.some(r => r.id === sid));
  if (record) return record;
  const focused = plan.active[sid];
  return focused && plan.tasks[focused] ? plan.tasks[focused] : Object.values(plan.tasks).find(t => t.executionSessionId === sid && t.mode === 'delegate');
}
export function delegationDepth(plan, task) {
  let depth = 0;
  for (let sid = ownerOf(plan, task); sid !== plan.rootSessionId;) {
    const parent = Object.values(plan.tasks).find(t => t.mode === 'delegate' && t.executionSessionId === sid);
    if (!parent) break;
    depth++; sid = ownerOf(plan, parent);
  }
  return depth;
}
function authorize(plan, sid, task) {
  if (sid === plan.rootSessionId) return;
  const bound = Object.values(plan.tasks).find(t => (t.executionSessionId === sid && t.mode === 'delegate') || t.recordSession?.id === sid);
  if (!bound || (task.id !== bound.id && !descendants(plan, bound.id).some(t => t.id === task.id))) fail('forbidden', 'Only tasks owned by the current session and their children can be operated on');
}
function validateGraph(plan) {
  // A parent cannot finish until its descendants finish. Depending on a
  // completed ancestor deadlocks that contract; explain how to model phases.
  for (const t of Object.values(plan.tasks)) {
    const seen = new Set([t.id]);
    for (let parent = plan.tasks[t.parentId]; parent && !seen.has(parent.id); parent = plan.tasks[parent.parentId]) {
      seen.add(parent.id);
      if (t.dependsOn.includes(parent.id)) fail('cycle', `${t.id} cannot depend on its parent or ancestor ${parent.id} completing: parentId expresses composition ownership, dependsOn expresses execution order; for sequential phases, make them sibling tasks and then add the dependency`);
    }
  }
  const visiting = new Set(), visited = new Set();
  const visit = id => { if (visiting.has(id)) fail('cycle', 'Task dependencies or hierarchy contain a cycle'); if (visited.has(id)) return; const t = plan.tasks[id]; if (!t) fail('not-found', `Dependency task does not exist: ${id}`); visiting.add(id); for (const d of [...t.dependsOn, ...children(plan, id).map(c => c.id)]) visit(d); visiting.delete(id); visited.add(id); };
  Object.keys(plan.tasks).forEach(visit);
}
function reopen(plan, task) {
  for (let t = task; t; t = plan.tasks[t.parentId]) {
    if (t.status === 'completed') { t.status = 'pending'; t.version++; t.attempt = null; }
  }
}
function stamp(plan, kind, taskId, detail) { plan.version++; plan.updatedAt = new Date().toISOString(); plan.events.push({ id: randomUUID(), kind, taskId, detail, at: plan.updatedAt }); plan.events = plan.events.slice(-500); }

export class TaskService {
  constructor(store, options = {}) { this.store = store; this.options = { maxDepth: 2, maxConcurrent: 2, maxTasks: 200, ...options }; this.listeners = new Set(); }
  subscribe(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  async change(operation) { const value = await this.store.transaction(operation); for (const listener of this.listeners) { try { listener(); } catch {} } return value; }
  view(sid) { const state = this.store.read(), plan = sessionPlan(state, sid); return { revision: state.revision, plan: plan ?? null, currentTaskId: plan ? currentTask(plan, sid)?.id ?? null : null, tool: plan?.views[sid] ?? null, limits: this.options }; }
  scope(state, sid) { const plan = sessionPlan(state, sid); if (!plan) fail('no-plan', 'The current session has no task plan yet'); return plan; }
  continuation(sid, ref, version) {
    const p = this.scope(this.store.read(), sid), t = resolveTask(p, ref); authorize(p, sid, t);
    if (t.version !== version) fail('stale', 'The task requirements have changed; refresh and try again');
    if (!['pending', 'paused', 'blocked', 'failed'].includes(t.status)) fail('state', 'The task cannot be continued right now; refresh the status');
    const ancestors = []; for (let a = p.tasks[t.parentId]; a; a = p.tasks[a.parentId]) ancestors.unshift(a);
    if (ancestors.some(a => a.status === 'cancelled')) fail('cancelled', 'The parent task was cancelled');
    return structuredClone({ rootSessionId: p.rootSessionId, task: t, ancestors });
  }
  async create(sid, input) {
    return this.change(state => {
      if (typeof sid !== 'string' || !sid || ['__proto__', 'prototype', 'constructor'].includes(sid)) fail('invalid', 'Invalid session ID');
      if (Object.hasOwn(state.sessions, sid)) fail('exists', 'A plan already exists; adjust it with incremental operations, as an existing plan cannot be overwritten');
      const plan = { id: randomUUID(), rootSessionId: sid, title: text(input.title, 'Title', 240), goal: text(input.goal, 'Goal'), version: 1, seq: 0, tasks: {}, active: {}, views: {}, events: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      state.plans[plan.id] = plan; state.sessions[sid] = plan.id;
      this.insert(plan, sid, input.tasks, null); validateGraph(plan); stamp(plan, 'plan', null, 'Plan generated by the main session model'); return structuredClone(plan);
    });
  }
  insert(plan, sid, inputs, defaultParent) {
    if (!Array.isArray(inputs) || !inputs.length) fail('invalid', 'Provide at least one to-do item');
    if (Object.keys(plan.tasks).length + inputs.length > this.options.maxTasks) fail('limit', 'The plan has reached the maximum number of tasks');
    const aliases = new Map(), created = [];
    for (const input of inputs) {
      if (input.ref && aliases.has(input.ref)) fail('invalid', 'Duplicate new task ref');
      const id = `T-${String(++plan.seq).padStart(3, '0')}`;
      if (input.ref) aliases.set(input.ref, id);
      const complexity = input.complexity ?? 'low';
      if (!['low', 'medium', 'high'].includes(complexity)) fail('invalid', 'Unknown task complexity');
      if (input.mode !== undefined && !['inline', 'delegate'].includes(input.mode)) fail('invalid', 'Unknown execution mode');
      const mode = complexity === 'high' && input.independent === true ? 'delegate' : input.mode ?? (complexity !== 'low' && input.independent === true ? 'delegate' : 'inline');
      if (!['inline', 'delegate'].includes(mode)) fail('invalid', 'Unknown execution mode');
      const task = { id, title: text(input.title, 'Task title', 240), instructions: text(input.instructions ?? input.title, 'Task requirements'), criteria: text(input.criteria ?? 'Complete the task objective and save the result', 'Completion criteria'), parentId: defaultParent, dependsOn: [], complexity, independent: input.independent === true, mode, status: 'pending', version: 1, attempts: 0, attempt: null, executionSessionId: null, report: null, history: [] };
      plan.tasks[id] = task; created.push({ task, input });
    }
    for (const { task, input } of created) {
      const resolve = ref => aliases.get(ref) ?? resolveTask(plan, ref).id;
      if (input.parentId != null) task.parentId = resolve(input.parentId);
      if (task.parentId) { const parent = plan.tasks[task.parentId]; authorize(plan, sid, parent); if (parent.status === 'cancelled') fail('cancelled', 'Cannot add items under a cancelled task'); }
      else if (sid !== plan.rootSessionId) fail('forbidden', 'Child sessions cannot create root tasks');
      if (input.dependsOn !== undefined && !Array.isArray(input.dependsOn)) fail('invalid', 'dependsOn must be an array of task IDs');
      task.dependsOn = [...new Set((input.dependsOn ?? []).map(resolve))];
    }
    validateGraph(plan); for (const { task } of created) if (task.parentId) reopen(plan, plan.tasks[task.parentId]); return created.map(x => structuredClone(x.task));
  }
  async add(sid, inputs, parentRef, expectedVersion) {
    return this.change(state => { const p = this.scope(state, sid); if (expectedVersion != null && p.version !== expectedVersion) fail('stale', 'The plan has changed; refresh and try again');
      const parent = parentRef != null ? resolveTask(p, parentRef) : currentTask(p, sid);
      if (parent) authorize(p, sid, parent);
      const made = this.insert(p, sid, inputs, parent?.id ?? null); stamp(p, 'add', parent?.id ?? null, made.map(t => t.id).join(', ')); return made;
    });
  }
  async update(sid, ref, patch, version) {
    return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t);
      if (t.version !== version) fail('stale', 'The task requirements have changed; refresh');
      if (!patch || !Object.keys(patch).length || Object.keys(patch).some(k => !['title', 'instructions', 'criteria', 'complexity', 'independent', 'mode', 'dependsOn', 'parentId'].includes(k))) fail('invalid', 'Invalid task modification fields');
      if (t.status === 'cancelled') fail('cancelled', 'Cancelled tasks cannot be modified');
      for (const k of ['title', 'instructions', 'criteria']) if (patch[k] !== undefined) t[k] = text(patch[k], k, k === 'title' ? 240 : 16000);
      if (patch.complexity !== undefined) { if (!['low', 'medium', 'high'].includes(patch.complexity)) fail('invalid', 'Unknown task complexity'); t.complexity = patch.complexity; }
      if (patch.independent !== undefined) { if (typeof patch.independent !== 'boolean') fail('invalid', 'independent must be a boolean'); t.independent = patch.independent; }
      if (patch.mode !== undefined) { if (!['inline', 'delegate'].includes(patch.mode)) fail('invalid', 'Unknown execution mode'); t.mode = patch.mode; }
      if (t.complexity === 'high' && t.independent) t.mode = 'delegate';
      if (patch.dependsOn !== undefined) { if (!Array.isArray(patch.dependsOn)) fail('invalid', 'Dependencies must be an array'); t.dependsOn = patch.dependsOn.map(r => resolveTask(p, r).id); }
      if (patch.parentId !== undefined) {
        if (patch.parentId === null) { if (sid !== p.rootSessionId) fail('forbidden', 'Only the main session can move a task to the root'); t.parentId = null; }
        else { const parent = resolveTask(p, patch.parentId); authorize(p, sid, parent); if (parent.status === 'cancelled') fail('cancelled', 'Cannot move under a cancelled task'); t.parentId = parent.id; }
      }
      validateGraph(p); t.version++; t.attempt = null; t.status = 'paused'; t.history.push({ kind: 'requirements', version: t.version, at: new Date().toISOString() }); if (t.parentId) reopen(p, p.tasks[t.parentId]);
      // Invalidate descendant executions that inherited the old requirements.
      for (const child of descendants(p, t.id)) if (!terminal(child)) { child.version++; child.attempt = null; child.status = 'paused'; }
      stamp(p, 'update', t.id, 'Requirements updated; the previous execution result is void'); return structuredClone(t);
    });
  }
  async cancel(sid, ref, version) {
    return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t); if (version !== t.version) fail('stale', 'The task version has changed');
      for (const item of [t, ...descendants(p, t.id)]) { item.status = 'cancelled'; item.version++; item.attempt = null; item.history.push({ kind: 'cancel', at: new Date().toISOString() }); }
      stamp(p, 'cancel', t.id, 'Task and session history preserved'); return structuredClone(t);
    });
  }
  async start(sid, ref) {
    return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t);
      if (!['pending', 'paused', 'blocked', 'failed'].includes(t.status)) fail('state', 'The task cannot be started right now');
      if (!t.dependsOn.every(id => p.tasks[id]?.status === 'completed')) fail('dependency', 'A prerequisite task has not completed');
      for (let ancestor = p.tasks[t.parentId]; ancestor; ancestor = p.tasks[ancestor.parentId]) if (ancestor.mode === 'delegate' && (!ancestor.executionSessionId || !['running', 'awaiting_children'].includes(ancestor.status))) fail('owner', 'Start the parent task responsible for this item first; child sessions cannot be reattached to the main session');
      for (let ancestor = p.tasks[t.parentId]; ancestor; ancestor = p.tasks[ancestor.parentId]) if (ancestor.mode === 'inline' && !ancestor.attempts) fail('owner', 'Start the parent task before executing its children; sessions cannot be created in advance for a parent item that has not executed');
      // Resolve the limit synchronously so the model sees inline in start's result,
      // instead of queueing a child that can never run while its parent waits.
      if (t.complexity === 'high' && t.independent) t.mode = 'delegate';
      if (t.mode === 'delegate' && delegationDepth(p, t) >= this.options.maxDepth) { t.mode = 'inline'; t.executionReason = 'Reached the child-session depth limit; executing in the current session'; }
      else t.executionReason = t.mode === 'delegate' ? 'Independent item, delegated to a child session' : 'Simple or context-sharing item, executed in the current session';
      if (t.mode === 'inline' && ownerOf(p, t) !== sid) fail('forbidden', 'Execute this in the session responsible for the task');
      const ancestors = new Set(); for (let x = p.tasks[t.parentId]; x; x = p.tasks[x.parentId]) ancestors.add(x.id);
      if (t.mode === 'inline' && Object.values(p.tasks).some(x => x.id !== t.id && !ancestors.has(x.id) && x.executionSessionId === sid && x.mode === 'inline' && x.status === 'running')) fail('busy', 'The current session already has an executing item');
      t.status = t.mode === 'delegate' ? 'queued' : 'running'; t.attempt = { id: randomUUID(), version: t.version, number: ++t.attempts };
      if (t.mode === 'inline') { t.executionSessionId = sid; p.active[sid] = t.id; }
      stamp(p, 'start', t.id, t.mode); return structuredClone(t);
    });
  }
  async bind(planId, taskId, attemptId, childId) {
    return this.change(state => { const p = state.plans[planId], t = p?.tasks[taskId]; if (!t || t.attempt?.id !== attemptId || t.status !== 'queued') fail('stale', 'The execution has expired');
      if (t.executionSessionId && t.executionSessionId !== childId && t.executionCreated !== false) {
        t.sessionHistory ??= [];
        t.sessionHistory.push({ sessionId: t.executionSessionId, parentSessionId: t.executionParentSessionId || ownerOf(p, t), status: t.report?.status || 'paused' });
      }
      t.executionCreated = false;
      t.executionParentSessionId = ownerOf(p, t); t.status = 'running'; t.executionSessionId = childId; state.sessions[childId] = p.id; p.active[childId] = t.id; stamp(p, 'delegate', t.id, childId);
    });
  }
  async activationReady(planId, taskId, attemptId) { return this.change(state => { const t = state.plans[planId]?.tasks[taskId]; if (t?.attempt?.id === attemptId) t.executionCreated = true; }); }
  async reserveRecord(planId, taskId) {
    return this.change(state => {
      const p = state.plans[planId], t = p?.tasks[taskId];
      if (!t || t.mode !== 'inline') fail('state', 'This item is not an inline task');
      if (!t.attempts) fail('state', 'The item has not executed yet; no child session is created');
      const parentSessionId = recordParentOf(p, t);
      if (!parentSessionId) fail('owner', 'The parent item session has not been created yet; the record will be built in its original place later');
      if (t.recordSession?.parentSessionId === parentSessionId) return structuredClone(t.recordSession);
      if (t.recordSession) { t.recordHistory ??= []; t.recordHistory.push({ ...t.recordSession, status: t.report?.status || 'paused' }); }
      t.recordSession = { id: randomUUID(), parentSessionId, created: false };
      state.sessions[t.recordSession.id] = p.id;
      return structuredClone(t.recordSession);
    });
  }
  async recordReady(planId, taskId, recordId) { return this.change(state => { const p = state.plans[planId], t = p?.tasks[taskId]; if (t?.recordSession?.id === recordId) { t.recordSession.created = true; delete t.recordError; stamp(p, 'record', taskId, 'Inline item child-session record saved'); } }); }
  async recordError(planId, taskId, message) { return this.change(state => { const t = state.plans[planId]?.tasks[taskId]; if (t) t.recordError = String(message).slice(0, 1000); }); }
  async assessDecomposition(sid, ref, needsSplit, reason) {
    return this.change(state => {
      const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t);
      if (t.executionSessionId !== sid || !['running', 'awaiting_children'].includes(t.status)) fail('state', 'Only items owned by the current execution session can be judged');
      if (typeof needsSplit !== 'boolean') fail('invalid', 'The decomposition decision must be a boolean');
      t.decomposition = { version: t.version, needsSplit, reason: text(reason, 'Decomposition basis', 2000), at: new Date().toISOString() };
      stamp(p, 'assess', t.id, needsSplit ? 'Model decided child items are needed' : 'Model decided to execute this layer directly');
      return { taskId: t.id, ...structuredClone(t.decomposition), message: needsSplit ? 'Use taskflow_add to save child items, then start them one by one; do not rebuild the main plan' : 'Execute this layer directly and submit the actual result on completion' };
    });
  }
  async wait(sid, ref) { return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); if (t.executionSessionId !== sid || t.status !== 'running') fail('state', 'The current task is not executing in this session'); t.status = 'awaiting_children'; stamp(p, 'wait', t.id, 'Waiting for child tasks; concurrency slot released'); }); }
  async resumeWaiting(planId, id) { return this.change(state => { const p = state.plans[planId], t = p.tasks[id]; if (t.status !== 'awaiting_children') return; t.status = 'running'; stamp(p, 'resume', id, 'Resuming work at this layer'); }); }
  async settle(sid, ref, attemptId, version, result, fromRuntime = false) {
    return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t);
      if (t.version !== version || t.attempt?.id !== attemptId) fail('stale', 'An old version or old execution result cannot complete the current task');
      if (t.executionSessionId !== sid) fail('forbidden', 'Only this execution session can submit the result');
      if (t.mode === 'delegate' && !fromRuntime) fail('final-report', 'Delegated tasks must return a final structured result; inline child items may complete through the tool');
      if (t.status === 'completed' && t.report?.attemptId === attemptId) return structuredClone(t);
      if (!['running', 'awaiting_children'].includes(t.status)) fail('state', 'The task is not currently executing');
      if (!['completed', 'failed', 'blocked'].includes(result.status)) fail('invalid', 'Invalid result status');
      if (result.status === 'completed' && children(p, t.id).some(c => !terminal(c))) fail('children', 'Child tasks have not finished; complete this layer\'s remaining work before reporting');
      const report = { status: result.status, summary: text(result.summary, 'Completion summary'), version, attemptId, at: new Date().toISOString() };
      t.report = report; t.history.push(report); t.status = result.status;
      if (p.active[sid] === t.id) { const parent = p.tasks[t.parentId]; if (parent?.executionSessionId === sid && ['running', 'awaiting_children'].includes(parent.status)) p.active[sid] = parent.id; else delete p.active[sid]; }
      if (result.status === 'completed') { const key = `${p.id}:${t.id}:${version}:${attemptId}`; if (!state.outbox.some(n => n.id === key)) state.outbox.push({ id: key, planId: p.id, taskId: t.id, targetSessionId: ownerOf(p, t), report, delivered: false }); }
      stamp(p, result.status, t.id, report.summary); return structuredClone(t);
    });
  }
  async openView(sid, input) {
    return this.change(state => { const p = this.scope(state, sid); if (!['browser', 'editor', 'terminal', 'plugin', 'orchestration'].includes(input.kind)) fail('invalid', 'Unknown tool view');
      if (input.expectedId && (p.views[sid]?.id !== input.expectedId || (input.requireOpen && !p.views[sid]?.open))) return;
      if (input.url) { const u = new URL(input.url); if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) fail('invalid', 'The browser address must be an HTTP(S) URL without credentials'); }
      if (input.filePath && !normalizeDocuments(input).some(f => f.path === input.filePath)) fail('invalid', 'The file path must be a local or workspace document path that supports preview');
      p.views[sid] = { id: input.id || randomUUID(), kind: input.kind, title: String(input.title ?? input.kind).slice(0, 240), url: input.url ?? null, files: normalizeDocuments(input), phase: ['running', 'failed'].includes(input.phase) ? input.phase : 'ready', autoOpen: input.autoOpen !== false, sourceTool: String(input.sourceTool ?? '').slice(0, 240), content: String(input.content ?? '').slice(0, 100000), open: true, taskId: currentTask(p, sid)?.id ?? null }; stamp(p, 'tool', p.views[sid].taskId, input.kind);
    });
  }
  async closeView(sid) { return this.change(state => { const p = this.scope(state, sid); if (p.views[sid]) p.views[sid].open = false; }); }
  async focus(sid, ref) { return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t); if (ownerOf(p, t) !== sid && t.executionSessionId !== sid) fail('forbidden', 'Switch to the session responsible for this task first'); p.active[sid] = t.id; }); }
  async reorder(sid, ref, direction, version) {
    return this.change(state => { const p = this.scope(state, sid), t = resolveTask(p, ref); authorize(p, sid, t);
      if (p.version !== version) fail('stale', 'The plan order has changed; refresh');
      if (![1, -1].includes(direction)) fail('invalid', 'direction must be 1 or -1');
      const all = Object.values(p.tasks), siblings = all.filter(x => x.parentId === t.parentId), target = siblings[siblings.indexOf(t) + direction];
      if (!target) return;
      const a = all.indexOf(t), b = all.indexOf(target); [all[a], all[b]] = [all[b], all[a]];
      p.tasks = Object.fromEntries(all.map(x => [x.id, x])); stamp(p, 'reorder', t.id, direction < 0 ? 'Moved up among siblings' : 'Moved down among siblings');
    });
  }
  async recover() { return this.change(state => { for (const p of Object.values(state.plans)) for (const t of Object.values(p.tasks)) if (['running', 'queued', 'awaiting_children'].includes(t.status)) { t.status = 'paused'; t.attempt = null; stamp(p, 'recovery', t.id, 'Host interrupted; plan preserved and explicit continuation required'); } }); }
}
