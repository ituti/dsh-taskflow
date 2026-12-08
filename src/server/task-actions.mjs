import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { randomUUID } from 'node:crypto';

function restoreLegacyRoute(scope, agent) {
  if (agent.model) return; // 0.2.2+ restores its own model-selection projection.
  const route = agent.session.requestHeader?.()?.config;
  if (!route?.provider || !route.model) throw new Error('Open the main session and select a model before continuing the task');
  // rc.3 has no Agent.model. Restore only an otherwise empty route; a live
  // model picker or later routing plugin must remain free to select a new one.
  scope.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const value = await next();
    return { ...value, variables: { ...value.variables, provider: value.variables.provider || route.provider, model: value.variables.model || route.model } };
  });
  scope.on('agent/request', async (_payload, next) => {
    const value = await next();
    return value.provider && value.model ? value : { ...value, provider: route.provider, model: route.model, ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }) };
  });
}

// A finished one-shot child must not be woken as an unrelated root agent.
export class TaskActions {
  constructor(ctx, service) { this.ctx = ctx; this.service = service; this.inFlight = new Map(); this.resuming = new Map(); this.handles = new Set(); this.unflushed = new Map(); }
  resume(sid, ref, version) {
    if (this.stopped) throw new Error('Taskflow has been unloaded');
    const request = this.service.continuation(sid, ref, version);
    const key = `${request.rootSessionId}:${request.task.id}:${version}:${request.task.attempt?.id ?? 'new'}`;
    if (this.inFlight.has(key)) return this.inFlight.get(key);
    const work = this.send(request, key).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, work); return work;
  }
  async root(sid) {
    const live = this.ctx.agents.get(sid); if (live) return live;
    if (!this.resuming.has(sid)) this.resuming.set(sid, (async () => {
      try { const handle = await this.ctx.agents.resume({ resumeSessionId: sid, setup: restoreLegacyRoute }); this.handles.add(handle); return handle.agent; }
      catch (error) { const raced = this.ctx.agents.get(sid); if (raced) return raced; throw error; }
      finally { this.resuming.delete(sid); }
    })());
    return this.resuming.get(sid);
  }
  async send({ rootSessionId, task, ancestors }, key) {
    const agent = await this.root(rootSessionId), prefix = `taskflow-resume:${key}:`;
    if (this.stopped) throw new Error('Taskflow has been unloaded');
    ({ task, ancestors } = this.service.continuation(rootSessionId, task.id, task.version));
    const pending = [...agent.inbox.nextStep, ...agent.inbox.nextTurn].find(m => m.id?.startsWith(prefix));
    const id = pending?.id || this.unflushed.get(key) || `${prefix}${randomUUID()}`;
    const seen = agent.session.snapshotEvents().some(e => e.type === 'user/message' && e.data?.id === id);
    if (!pending && !seen) {
      const message = createUserMessage({ source: { kind: 'taskflow', form: 'action', summary: `Continue ${task.id}` }, content: [{ type: 'text', text: [
        `The user clicked continue on ${task.id}: ${task.title}. This is an execution request: actually call the task tools to make progress instead of only describing the next step.`,
        `Parent task chain: ${ancestors.map(t => `${t.id}(${t.status},${t.mode})`).join(' → ') || 'main task'}.`,
        'First call taskflow_status to read the latest state; if a delegating parent task has stopped, start with taskflow_start from the outermost delegated parent task that is not running, so a new child session continues the target item. Do not reattach children to the main session.',
        'Preserve completed items and their results; do not recreate checklists with the same name or duplicate existing children. Delegate complex, independent items to child sessions and run simple items in the responsible session.',
        `Last result: ${task.report?.summary ?? 'not executed yet'}.`,
        'If external conditions are still unmet, explicitly list the missing inputs or actions and save the blocking reason; never falsely claim completion.',
      ].join('\n') }] });
      this.unflushed.set(key, id); agent.followup({ ...message, id });
    }
    if (!await this.ctx.sessions.flush(agent.session)) throw new Error('The execution request was not persisted; please try again');
    this.unflushed.delete(key);
    return { accepted: true, sessionId: rootSessionId, taskId: task.id, message: `Submitted an execution request for ${task.id} to the main session; waiting for the model to execute it.` };
  }
  async dispose() { this.stopped = true; await Promise.allSettled(this.inFlight.values()); await Promise.allSettled([...this.handles].map(h => h.dispose())); this.handles.clear(); this.unflushed.clear(); }
}
