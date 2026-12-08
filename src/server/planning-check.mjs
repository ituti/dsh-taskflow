import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { children } from '../domain/task-service.mjs';

const allowed = new Set(['taskflow_assess', 'taskflow_plan', 'taskflow_status']);
const questions = new Set(['ask_user', 'ask_user_question', 'ask_question']);
const MAX_STEPS = 4, MAX_RETRIES = 2;

/** Transient admission checks; the persistent task ledger remains authoritative. */
export class PlanningCheck {
  constructor(service, enabled = true) { this.service = service; this.enabled = enabled; this.states = new WeakMap(); this.statuses = new Map(); }
  view(sid) { const state = this.statuses.get(sid); return this.service.view(sid).plan && !state?.taskId ? null : state ?? null; }
  publish(agent, state) { this.statuses.set(agent.session.id, { phase: state.phase, retries: state.retries, message: state.message, ...(state.taskId ? { taskId: state.taskId } : {}) }); }
  taskToAssess(agent) {
    const view = this.service.view(agent.session.id), task = view.plan?.tasks[view.currentTaskId];
    if (!this.enabled || !task || task.executionSessionId !== agent.session.id || task.status !== 'running' || task.complexity === 'low' || children(view.plan, task.id).length) return null;
    if (task.decomposition?.version === task.version && !task.decomposition.needsSplit) return null;
    return task;
  }
  enter(agent, turn, messages) {
    if (!this.enabled) return null;
    if (this.service.view(agent.session.id).plan) {
      const task = this.taskToAssess(agent);
      if (!task) { this.statuses.delete(agent.session.id); return null; }
      let state = this.states.get(agent);
      if (state?.turn !== turn || state.taskId !== task.id || state.version !== task.version) {
        state = { turn, taskId: task.id, version: task.version, phase: 'assessing', retries: 0, steps: 0, message: `Before executing, the model must decide whether ${task.id} should be split into child items` };
        this.states.set(agent, state);
      }
      if (++state.steps > MAX_STEPS && state.phase !== 'blocked') this.block(agent, state);
      this.publish(agent, state); return state;
    }
    let state = this.states.get(agent);
    if (state?.turn !== turn) {
      // Don't impose a planning stage on host background agents or system notices.
      if (!messages.some(m => m.source?.kind === 'user')) return null;
      state = { turn, phase: 'assessing', retries: 0, steps: 0, message: 'Deciding whether a task plan is needed' };
      this.states.set(agent, state);
    }
    // A later step can only enter after the question tool has settled. Resume
    // checking the clarified goal instead of leaving an unlimited needs-info bypass.
    if (state.phase === 'needs-info') { state.phase = 'assessing'; state.steps = 0; state.message = 'Information supplied; deciding on the task plan'; }
    if (++state.steps > MAX_STEPS && !['skipped', 'blocked', 'needs-info'].includes(state.phase)) this.block(agent, state);
    this.publish(agent, state);
    return state;
  }
  assess(agent, needsPlan, reason, taskId) {
    const state = this.states.get(agent);
    if (!reason.trim()) throw new Error('State the basis for the complexity judgment');
    const view = this.service.view(agent.session.id);
    if (view.plan) {
      const ref = taskId || view.currentTaskId;
      if (!ref) throw new Error('Start the to-do item before judging whether to decompose it');
      return this.service.assessDecomposition(agent.session.id, ref, needsPlan, reason);
    }
    if (!this.enabled || !state) return { needsPlan, reason, message: needsPlan ? 'Call taskflow_plan to save the actual to-dos' : 'You may answer directly; no task plan has been created' };
    state.phase = needsPlan ? 'planning' : 'skipped';
    state.message = needsPlan ? 'A task plan is needed; waiting for the checklist to be saved' : reason;
    this.publish(agent, state);
    return { needsPlan, reason, message: needsPlan ? 'Call taskflow_plan now; only a successful return means the checklist exists' : 'No checklist is needed this turn; answer directly' };
  }
  guard(exec) {
    const agent = exec.agent, state = agent && this.states.get(agent);
    if (agent && this.taskToAssess(agent)) {
      if (questions.has(exec.name) || ['taskflow_assess', 'taskflow_add', 'taskflow_status'].includes(exec.name)) return;
      return 'Before executing, judge the current item\'s complexity: taskflow_assess(needsPlan:false, reason, taskId) means completing it directly; if it needs decomposition, use taskflow_add to save concrete children under the current task, then taskflow_start them one by one. An existing main plan does not mean subtasks need no further judgment.';
    }
    if (!this.enabled || !state || this.service.view(agent.session.id).plan || state.phase === 'skipped') return;
    if (state.phase === 'blocked') return state.message;
    if (questions.has(exec.name)) { state.phase = 'needs-info'; state.message = 'Waiting for additional task information'; this.publish(agent, state); return; }
    if (allowed.has(exec.name)) return;
    return 'No task checklist yet: for complex tasks call taskflow_plan first; for short questions first call taskflow_assess(needsPlan:false, reason) to state that no plan is needed; if information is insufficient, ask first.';
  }
  block(agent, state) {
    if (state.taskId) {
      state.phase = 'blocked'; state.message = `The decomposition decision for ${state.taskId} was not completed; automatic retries have stopped. Explicitly continue this task and decide whether it needs child items.`;
      this.publish(agent, state); return;
    }
    state.phase = 'blocked'; state.message = 'Automatic planning did not create a task checklist; automatic retries have stopped. You may ask for replanning in the conversation; the current answer or document does not mean the checklist exists.';
    this.publish(agent, state);
  }
  stopping(agent, turn, signal) {
    const state = this.states.get(agent);
    if (state?.taskId) {
      if (signal?.aborted || state.turn !== turn || !this.taskToAssess(agent) || state.phase === 'blocked') return;
      if (state.retries >= MAX_RETRIES || state.steps >= MAX_STEPS) { this.block(agent, state); return; }
      state.retries++; this.publish(agent, state);
      agent.steer(createUserMessage({ source: { kind: 'taskflow', form: 'notice', summary: 'Child task decomposition check' }, content: [{ type: 'text', text: `${state.taskId} has not completed its pre-execution decomposition decision. Consider the current task\'s requirements, deliverables, and complexity: if it needs decomposition, use taskflow_add to save concrete children; if it can run directly, use taskflow_assess(needsPlan:false, reason, taskId:"${state.taskId}") to state the basis. Do not rebuild the plan, and do not redo completed items.` }] }));
      return;
    }
    if (signal?.aborted || !this.enabled || !state || state.turn !== turn || this.service.view(agent.session.id).plan || ['skipped', 'blocked', 'needs-info'].includes(state.phase)) return;
    if (state.retries >= MAX_RETRIES || state.steps >= MAX_STEPS) { this.block(agent, state); return; }
    state.retries++;
    state.message = `No task checklist yet; retrying (${state.retries}/${MAX_RETRIES})`;
    this.publish(agent, state);
    agent.steer(createUserMessage({ source: { kind: 'taskflow', form: 'notice', summary: 'Task plan not recorded check' }, content: [{ type: 'text', text: `${state.message}. Respond to the original user objective: for complex tasks or tasks that explicitly require a plan, call taskflow_plan to save concrete to-dos; for short questions, call taskflow_assess(needsPlan:false, reason); if information is missing, ask. Do not redo completed business operations, and do not treat an output document as the task ledger.` }] }));
  }
  async pauseBlocked(agent) {
    const state = this.states.get(agent); if (!state?.taskId || state.phase !== 'blocked') return;
    const t = this.service.view(agent.session.id).plan?.tasks[state.taskId];
    if (t?.mode === 'inline' && t.version === state.version && t.executionSessionId === agent.session.id && t.status === 'running') {
      await this.service.settle(agent.session.id, t.id, t.attempt.id, t.version, { status: 'blocked', summary: state.message });
    }
  }
  forget(agent) { this.states.delete(agent); this.statuses.delete(agent.session.id); }
}
