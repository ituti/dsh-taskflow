import { randomUUID } from 'node:crypto';
import { children, ownerOf } from '../domain/task-service.mjs';

export const RESULT_SCHEMA = { type: 'object', additionalProperties: false, required: ['status', 'summary'], properties: {
  status: { type: 'string', enum: ['completed', 'blocked', 'failed'] },
  summary: { type: 'string' },
} };

/** One scheduler for the whole tree. Waiting ancestors relinquish their slots. */
export class TaskRuntime {
  constructor(service, host) {
    this.service = service; this.host = host; this.runs = new Map(); this.waiters = new Map(); this.stopped = false; this.pumping = false;
    this.unsubscribe = service.subscribe(() => this.kick());
  }
  kick() { if (this.stopped || this.scheduled) return; this.scheduled = true; queueMicrotask(() => { this.scheduled = false; this.pump().catch(error => this.host.log?.(error)); }); }
  slots() { return [...this.runs.values()].filter(run => run.holdsSlot).length; }
  async pump() {
    if (this.stopped) return; if (this.pumping) { this.rerun = true; return; } this.pumping = true;
    try {
      let state = this.service.store.read();
      for (const [key, run] of this.runs) {
        const task = state.plans[run.planId]?.tasks[run.taskId];
        if (!task || task.attempt?.id !== run.attemptId || task.status === 'cancelled') { run.controller.abort(); continue; }
        if (task.status === 'awaiting_children') run.holdsSlot = false;
      }
      await this.deliver();
      for (const [key, wait] of this.waiters) {
        const p = state.plans[wait.planId], t = p?.tasks[wait.taskId];
        if (!t || t.attempt?.id !== wait.attemptId) { this.waiters.delete(key); wait.reject(new Error('The execution version being awaited is no longer valid')); continue; }
        // Return pending inline work to its responsible model; waiting for it
        // inside that same model call would deadlock the conversation.
        const pending = children(p, t.id).filter(c => ['running', 'queued', 'awaiting_children'].includes(c.status) && !(c.mode === 'inline' && c.executionSessionId === wait.sessionId));
        if (!pending.length && this.slots() < this.service.options.maxConcurrent) {
          const run = this.runs.get(key); if (run) run.holdsSlot = true;
          this.waiters.delete(key); await this.service.resumeWaiting(p.id, t.id); wait.resolve(children(p, t.id).map(c => ({ id: c.id, status: c.status, report: c.report })));
        }
      }
      state = this.service.store.read();
      for (const p of Object.values(state.plans)) for (const t of Object.values(p.tasks)) {
        if (this.stopped || this.slots() >= this.service.options.maxConcurrent) break;
        if (t.mode !== 'delegate' || t.status !== 'queued' || !t.dependsOn.every(id => p.tasks[id]?.status === 'completed')) continue;
        const key = `${p.id}:${t.id}`; if (this.runs.has(key)) continue;
        const parentSessionId = ownerOf(p, t), parent = this.host.agent(parentSessionId);
        if (!parent) continue;
        let depth = 0; for (let sid = parentSessionId; sid !== p.rootSessionId;) { const bound = Object.values(p.tasks).find(x => x.mode === 'delegate' && x.executionSessionId === sid); if (!bound) break; depth++; sid = ownerOf(p, bound); }
        if (depth >= this.service.options.maxDepth) {
          await this.service.change(s => { const live = s.plans[p.id].tasks[t.id]; if (live.attempt?.id === t.attempt.id) { live.mode = 'inline'; live.status = 'pending'; live.attempt = null; } });
          continue;
        }
        const run = { planId: p.id, taskId: t.id, attemptId: t.attempt.id, holdsSlot: true, controller: new AbortController() };
        this.runs.set(key, run);
        run.promise = this.perform(p, t, parent, run).catch(error => this.host.log?.(error)).finally(() => { this.runs.delete(key); this.kick(); });
      }
      await this.deliver();
    } finally { this.pumping = false; if (this.rerun) { this.rerun = false; this.kick(); } }
  }
  async perform(plan, task, parent, run) {
    const childId = randomUUID(); let activation;
    try {
      // Persist the reserved child binding before it can call any taskflow tool.
      await this.service.bind(plan.id, task.id, run.attemptId, childId);
      activation = await this.host.start({ childId, parent, signal: run.controller.signal, maxDepth: this.service.options.maxDepth,
        label: `${task.id} ${task.title}`, outputSchema: RESULT_SCHEMA,
        prompt: [{ type: 'text', text: [
          `You are responsible for ${task.id}: ${task.title}.`, `Overall objective: ${plan.goal}`, `Execution requirements: ${task.instructions}`, `Completion criteria: ${task.criteria}`,
          `Item complexity: ${task.complexity}. Before executing, judge whether decomposition is needed: if so, use taskflow_add to add concrete child items under this item, then taskflow_start them one by one; if not, use taskflow_assess(needsPlan:false, reason, taskId:"${task.id}") to record the basis. Child items are judged by their own complexity and may produce grandchildren. Keep simple items in this session.`,
          'First call taskflow_status to read existing children and continue unfinished items under their original IDs; keep completion records and do not replan. Items that are high with independent=true should be delegated; do not force them to inline.',
          `Previous result of this task: ${task.report?.summary ?? 'none'}. Existing children: ${JSON.stringify(children(plan, task.id).map(t => ({ id: t.id, status: t.status, report: t.report })))}`,
          'When there are child items, first use taskflow_wait to await their results, then finish this layer\'s remaining work. Completing children does not mean you are done.',
          'Keep the actual execution process, key findings, and phase results in the current child session and save them through taskflow_progress: state this step\'s goal, actual operations, key findings or verification results, and the next step or blocking reason, attaching tables, code snippets, and artifact paths when needed; record only observable facts and never substitute vague status. Do not send intermediate steps back to the parent task one by one. After saving the final result in this child session, notify only the direct parent task of the completion summary and evidence.',
          'Finally return a structured result {"status":"completed|blocked|failed","summary":"actual result and evidence"}. Parent-session review is not required.',
          'Report only work that was actually completed; on failure or missing input return failed/blocked. Do not call native delegation tools to bypass the task tree.',
          `Dependency results: ${JSON.stringify(task.dependsOn.map(id => ({ id, report: plan.tasks[id].report })))}`,
        ].join('\n') }],
      });
      if (activation.childId !== childId) throw new Error('The host did not use the persisted child session ID');
      run.activation = activation;
      await this.service.activationReady(plan.id, task.id, run.attemptId);
      const result = await activation.result;
      if (result.stopReason !== 'completed') throw new Error(`Subtask stopped: ${result.stopReason}`);
      const report = result.structured;
      if (!report || !['completed', 'blocked', 'failed'].includes(report.status) || typeof report.summary !== 'string') throw new Error('The subtask returned no valid structured result');
      await this.service.settle(childId, task.id, run.attemptId, task.version, report, true);
    } catch (error) {
      try { await this.service.settle(childId, task.id, run.attemptId, task.version, { status: 'failed', summary: String(error.message) }, true); }
      catch (settleError) { if (settleError.code !== 'stale' && settleError.code !== 'state') this.host.log?.(settleError); }
    } finally {
      try { await activation?.dispose(); } catch (error) { this.host.log?.(error); }
    }
  }
  async wait(sid, taskId, signal) {
    const view = this.service.view(sid), t = view.plan.tasks[taskId], key = `${view.plan.id}:${taskId}`;
    if (this.waiters.has(key)) throw new Error('This task is already waiting for child results');
    await this.service.wait(sid, taskId);
    const result = new Promise((resolve, reject) => {
      const abort = () => { this.waiters.delete(key); reject(new Error('Wait cancelled')); };
      this.waiters.set(key, { planId: view.plan.id, sessionId: sid, taskId, attemptId: t.attempt.id, resolve: value => { signal?.removeEventListener('abort', abort); resolve(value); }, reject: error => { signal?.removeEventListener('abort', abort); reject(error); } });
      if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    });
    this.kick(); return result;
  }
  async deliver() {
    for (const notice of this.service.store.read().outbox.filter(n => !n.delivered)) {
      const task = this.service.store.read().plans[notice.planId]?.tasks[notice.taskId];
      if (!task || task.status !== 'completed' || task.version !== notice.report.version || task.attempt?.id !== notice.report.attemptId) {
        await this.service.store.transaction(s => { const n = s.outbox.find(n => n.id === notice.id); if (n) { n.delivered = true; n.superseded = true; } });
        continue;
      }
      try {
        if (await this.host.recordResult?.(notice) === false) continue;
        const current = this.service.store.read().plans[notice.planId]?.tasks[notice.taskId];
        if (current?.status !== 'completed' || current.version !== notice.report.version || current.attempt?.id !== notice.report.attemptId) continue;
        if (await this.host.notify(notice) !== false) await this.service.store.transaction(s => { const live = s.outbox.find(n => n.id === notice.id); if (live) live.delivered = true; });
      }
      catch (error) { this.host.log?.(error); }
    }
  }
  async dispose() {
    this.stopped = true; this.unsubscribe(); for (const wait of this.waiters.values()) wait.reject(new Error('Taskflow has been unloaded')); this.waiters.clear();
    for (const run of this.runs.values()) { run.controller.abort(); await run.activation?.dispose().catch(error => this.host.log?.(error)); }
    await Promise.allSettled([...this.runs.values()].map(run => run.promise));
  }
}
