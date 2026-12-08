import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { PLANNING_PROMPT } from './prompts.mjs';

export function registerSessionContext(ctx, service, config, planning) {
  ctx.systemPrompt.section({ name: 'taskflow', order: 155, text: config.autoPlan === false ? PLANNING_PROMPT.replace(/^[^\n]+/, 'You own the persistent task plan. Call taskflow_plan only when the user explicitly asks for a task plan. Make incremental changes only to an existing plan, and never use todo_write as the ledger.') : PLANNING_PROMPT, interpolate: false });
  ctx.on('agent/pre-step', async ({ agent, turn }, next) => {
    const decision = await next(); if (decision.kind === 'reject') return decision;
    const view = service.view(agent.session.id);
    if (!view.plan && config.autoPlan === false) return decision;
    const state = planning?.enter(agent, turn, decision.messages);
    if (state?.phase === 'blocked') { await planning?.pauseBlocked(agent); return { kind: 'reject' }; }
    const content = view.plan ? JSON.stringify({ title: view.plan.title, planVersion: view.plan.version, currentTaskId: view.currentTaskId, tasks: Object.values(view.plan.tasks).map(t => ({ id: t.id, title: t.title, parentId: t.parentId, complexity: t.complexity, independent: t.independent, decomposition: t.decomposition, mode: t.mode, status: t.status, version: t.version, attempt: t.attempt, dependsOn: t.dependsOn })) }) : state?.phase === 'skipped' ? `This turn was judged to need no checklist: ${state.message}. You may answer directly without re-judging; re-judge if the task scope changes.` : 'This session has no persistent plan yet. For complex multi-step tasks, first call taskflow_plan to save the array; for short questions, first call taskflow_assess(needsPlan:false, reason) to decide that no plan is needed. Ask first if information is missing. Correct inputs according to the current tool declarations and errors; do not skip planning because of past call failures.';
    const assessment = state?.taskId ? `\nTaskflow pre-execution decomposition check: ${state.taskId} is a medium- or high-complexity item. Judge from the actual work whether it needs child items: if so, use taskflow_add to save children under the current task; if not, use taskflow_assess(needsPlan:false, reason, taskId:"${state.taskId}") to record the basis. Apply the same rule to child items, which may produce grandchildren in turn. Judge before executing; an existing main checklist does not mean the judgment is done.` : '';
    return { ...decision, messages: [...decision.messages, createUserMessage({ content: [{ type: 'text', text: `${view.plan ? 'Taskflow current persistent state (plan exists; do not rebuild)' : 'Taskflow planning check'}:\n${content}${assessment}` }], source: { kind: 'taskflow', form: 'notice', summary: 'Persistent task state' } })] };
  }, { global: true });
  ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => { planning?.stopping(agent, turn, signal); await planning?.pauseBlocked(agent); }, { global: true });
  ctx.on('agent/disposed', ({ agent }) => { planning?.forget(agent); }, { global: true });
  ctx.tools.guard(exec => {
    const denial = planning?.guard(exec); if (denial) return denial;
    const sid = exec.agent?.session.id; if (!sid || !service.view(sid).plan) return;
    if (['subagent', 'subagent_fork', 'workflow'].includes(exec.name)) return 'Delegate with taskflow_add / taskflow_start to preserve hierarchy and concurrency limits';
  });
}
