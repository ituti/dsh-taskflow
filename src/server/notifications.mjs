import { createUserMessage } from '@deepseek-ai/dsh-llm';

// Deterministic message IDs pair with the persistent outbox; delivery is confirmed only after a successful flush.
export function createNoticeSender(ctx) {
  return async notice => {
    const agent = ctx.agents.get(notice.targetSessionId); if (!agent) return false;
    const messageId = `taskflow-${notice.id}`;
    const hasMessage = value => value && typeof value === 'object' && (value.id === messageId || Object.values(value).some(v => Array.isArray(v) ? v.some(hasMessage) : v && typeof v === 'object' && hasMessage(v)));
    const seen = agent.session.snapshotEvents().some(hasMessage) || [...agent.inbox.nextStep, ...agent.inbox.nextTurn].some(m => m.id === messageId);
    if (!seen) {
      const message = createUserMessage({ content: [{ type: 'text', text: `Task ${notice.taskId} is completed and was checked off automatically.\n${notice.report.summary}\nNo further verification or approval is needed; continue the remaining work of the current parent task.` }], source: { kind: 'taskflow', form: 'notice', summary: `${notice.taskId} completed` } });
      agent.steer({ ...message, id: messageId });
    }
    // Seeing a message in RAM does not prove that an earlier failed flush succeeded.
    if (!await ctx.sessions.flush(agent.session)) throw new Error('The completion notice is not yet persisted; keeping it for redelivery');
    return true;
  };
}

