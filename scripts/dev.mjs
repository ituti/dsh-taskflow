// Isolated acceptance host. Never reads the user's DSH profile or model keys.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm';
import Subagents from '@deepseek-ai/dsh-subagent';
import * as Spawn from '@deepseek-ai/dsh-subagent-spawn-in-process';
import * as Jsonl from '@deepseek-ai/dsh-session-persistence-jsonl';
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit';
import * as Plugin from '../index.js';
import { syncPrdAssets } from './prd-assets.mjs';
import { sessionTree } from '../src/client/model.mjs';

const root = process.cwd(), dataDir = process.env.TASKFLOW_DEV_DATA || join(root, '.local/dev');
await mkdir(dataDir, { recursive: true });
const ctx = new Context(), queues = new Map();
await mountAgentLoopTestDependencies(ctx, { workingDirectory: true });
await ctx.plugin(Jsonl, { root: join(dataDir, 'sessions'), compression: 'none' });
await ctx.plugin(Subagents, { maxDepth: 2, maxActiveSubagents: 4 });
await ctx.plugin(Spawn, { providerName: 'spawn' });
const done = summary => ({ name: 'structured_output', args: { status: 'completed', summary } });
ctx.llm.registerAdapter(['fixture'], new class extends LlmAdapter {
  async resolveModel(provider, model) { return { provider, id: model, name: model }; }
  async *stream(options) {
    await new Promise(resolve => setTimeout(resolve, 300));
    if (options.purpose === 'taskflow.quick-replies') {
      const p = ctx.taskflow.service.view(options.sessionId).plan;
      const next = Object.values(p?.tasks ?? {}).find(t => !['completed', 'cancelled'].includes(t.status));
      yield { type: 'block-end', index: 0, block: { type: 'text', text: JSON.stringify([{ label: 'View progress', text: 'Report the actual progress and blocking reasons of the existing plan without rebuilding the checklist.' }, { label: next ? `Continue ${next.id}` : 'Compile completed results', text: next ? `Continue ${next.id} and keep completed items.` : 'Compile the results and evidence of completed items.' }, { label: 'Add abnormal-file check', text: 'Add an abnormal-file check under the file-validation item after confirming the concrete parent task.' }]) } };
      yield { type: 'finish', reason: { kind: 'stop' } }; return;
    }
    const sid = options.sessionId, view = ctx.taskflow.service.view(sid), own = view.currentTaskId;
    if (ctx.taskflow.planning.taskToAssess({ session: { id: sid } })) {
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: crypto.randomUUID(), name: 'taskflow_assess', arguments: JSON.stringify({ taskId: own, needsPlan: false, reason: 'Single-step drill of the fixed-response model; no real business work or automatic complexity judgment' }) } };
      yield { type: 'finish', reason: { kind: 'tool-calls' } }; return;
    }
    const job = queues.get(sid)?.shift();
    const call = job ? await job() : sid !== 'taskflow-dev-main' && view.plan?.tasks[own]?.status === 'running' ? done('The fixed-response model completed the child-session process drill; this summary does not represent real business execution.') : null;
    if (call) { yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: crypto.randomUUID(), name: call.name, arguments: JSON.stringify(call.args) } }; yield { type: 'finish', reason: { kind: 'tool-calls' } }; }
    else { yield { type: 'block-end', index: 0, block: { type: 'text', text: own ? `Executing ${own}.` : 'Process state saved. You can view progress, add items, or continue execution.' } }; yield { type: 'finish', reason: { kind: 'stop' } }; }
  }
}());
await ctx.plugin(Plugin, { dataDir: join(dataDir, 'taskflow'), maxDepth: 2, maxConcurrent: 2 });
const harness = await mountAgentLoopTestHarness(ctx);
async function getAgent(sid) {
  if (ctx.agents.get(sid)) return ctx.agents.get(sid);
  if (ctx.taskflow.service.view(sid).plan) return (await ctx.agents.resume({ resumeSessionId: sid, agentOptions: { provider: 'fixture', model: 'acceptance-fixture', maxTokens: 3000 } })).agent;
  return harness.create(sid, { provider: 'fixture', model: 'acceptance-fixture', maxTokens: 3000 }, { cwd: root });
}
await getAgent('taskflow-dev-main');
await syncPrdAssets();
const bundle = await build({ entryPoints: ['scripts/dev-client.jsx'], bundle: true, write: false, format: 'iife', platform: 'browser', loader: { '.css': 'text' }, charset: 'utf8' });
const prototype = await readFile(join(root, 'docs/prototype/dsh-taskflow-prd.html'), 'utf8');
const theme = prototype.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
const layout = [...prototype.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)][1][1];
const shell = await readFile(join(root, 'scripts/dev.html'), 'utf8');
function command(sid, prompt) {
  const service = ctx.taskflow.service, p = service.view(sid).plan;
  const tool = (name, args) => () => ({ name, args });
  if (!p) return [tool('taskflow_plan', { title: prompt.slice(0, 50), goal: prompt, tasks: [{ title: 'Confirm import scope and boundaries', ref: 'scope' }, { title: 'Define document structure and deduplication', ref: 'schema', parentId: 'scope' }, { title: 'Abnormal file check', parentId: 'schema' }, { title: 'Independent subtask flow verification', complexity: 'high', independent: true }] })];
  const add = prompt.match(/^(?:add one under\s*(.+?):?\s*)?add(?: an)?\s*(.+)$/i);
  if (add) return [tool('taskflow_add', { parentId: add[1]?.trim(), tasks: [{ title: add[2].trim() }] })];
  const start = prompt.match(/(?:continue|resume)\s*(T-\d+)/i);
  if (start) return [tool('taskflow_start', { taskId: start[1] }), () => { const t = service.view(sid).plan.tasks[start[1]]; return t.mode === 'inline' ? { name: 'taskflow_complete', args: { taskId: t.id, version: t.version, attemptId: t.attempt.id, summary: 'The fixed-response model completed the inline execution process drill; no real business operations were performed.' } } : { name: 'taskflow_status', args: {} }; }];
  return [tool('taskflow_status', {})];
}
async function body(req) {
  let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 200000) throw new Error('Request too large'); } return JSON.parse(raw || '{}');
}
function messages(sid) {
  const session = ctx.agents.get(sid)?.session || ctx.sessions.get(sid); if (!session) return [];
  return session.snapshotEvents().filter(e => ['user/message', 'assistant/message'].includes(e.type)).flatMap(e => {
    const m = e.data.message ?? e.data;
    if (m.source?.kind === 'runtime-context' || m.source?.summary === 'Persistent task state') return [];
    const content = (m.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    return content ? [{ role: m.role, content, source: m.source?.kind }] : [];
  }).slice(-40);
}
const port = Number(process.env.TASKFLOW_DEV_PORT || 4173);
const server = createServer(async (req, res) => {
  try {
    if (req.headers.origin && req.headers.origin !== `http://127.0.0.1:${port}`) { res.writeHead(403).end(); return; }
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    let result, type = 'application/json; charset=utf-8';
    if (req.method === 'GET' && url.pathname === '/') { result = shell; type = 'text/html; charset=utf-8'; }
    else if (req.method === 'GET' && url.pathname === '/app.js') { result = bundle.outputFiles[0].text; type = 'text/javascript; charset=utf-8'; }
    else if (req.method === 'GET' && url.pathname === '/theme.css') { result = theme; type = 'text/css; charset=utf-8'; }
    else if (req.method === 'GET' && url.pathname === '/prototype.css') { result = layout; type = 'text/css; charset=utf-8'; }
    else if (req.method === 'GET' && url.pathname === '/prototype') { result = prototype; type = 'text/html; charset=utf-8'; }
    else if (req.method === 'GET' && url.pathname === '/tool-page') { result = '<html lang="en"><meta charset="utf-8"><body style="font:16px system-ui;padding:32px"><h2>Local tool page</h2><p>Verifies the real iframe mount, address, and session binding.</p><label>Test input <input placeholder="Type something"></label></body></html>'; type = 'text/html; charset=utf-8'; }
    else if (req.method === 'POST' && url.pathname === '/rpc') {
      const a = await body(req), sid = a.sessionId ?? 'taskflow-dev-main', s = ctx.taskflow.service;
      if (a.method === 'taskflow/view') result = s.view(sid);
      else if (a.method === 'taskflow/action') {
        if (a.action === 'focus') result = await s.focus(sid, a.taskId);
        else if (a.action === 'resume') {
          const request = s.continuation(sid, a.taskId, a.version);
          const owner = request.ancestors.find(t => t.mode === 'delegate' && !['running', 'awaiting_children'].includes(t.status));
          queues.set(request.rootSessionId, command(request.rootSessionId, `continue ${owner?.id || a.taskId}`));
          result = await ctx.taskflow.actions.resume(sid, a.taskId, a.version);
        }
        else if (a.action === 'cancel') result = await s.cancel(sid, a.taskId, a.version);
        else if (a.action === 'reorder') result = await s.reorder(sid, a.taskId, a.direction, a.expectedVersion);
        else if (a.action === 'close-view') result = await s.closeView(sid);
        else if (a.action === 'quick-replies') result = await ctx.taskflow.replies.request(sid, a.refresh === true);
        else throw new Error('Unknown operation');
      } else if (a.method === 'dev/state') {
        if (!ctx.sessions.get(sid)) await getAgent(sid);
        const p = s.view(sid).plan;
        const flatten = nodes => nodes.flatMap(t => [{ id: t.executionSessionId, title: `${t.id} ${t.title}`, parentId: t.target.parentSessionId, record: t.target.mode === 'one-shot' }, ...flatten(t.children)]);
        result = { plan: p, sessions: [{ id: 'taskflow-dev-main', title: p?.title ?? 'Main session', parentId: null }, ...flatten(sessionTree(p))], messages: messages(sid) };
      } else if (a.method === 'dev/message') {
        const prompt = String(a.text ?? '').trim(); if (!prompt || prompt.length > 16000) throw new Error('Message is empty or too long');
        if (Object.values(s.view(sid).plan?.tasks ?? {}).some(t => t.recordSession?.id === sid)) throw new Error('This is an execution record; return to the responsible session to continue the conversation');
        const agent = await getAgent(sid); if (agent.isRunning) throw new Error('Wait for the current execution to finish');
        queues.set(sid, command(sid, prompt));
        agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] })); result = { ok: true };
      } else if (a.method === 'dev/tool') { await s.openView(sid, { kind: a.kind ?? 'browser', title: 'Local acceptance tool', url: a.kind === 'terminal' ? undefined : `http://127.0.0.1:${port}/tool-page`, content: a.kind === 'terminal' ? 'Taskflow acceptance output\nThis shows tool output without executing commands.' : undefined }); result = { ok: true }; }
      else throw new Error('Unknown request');
      result = JSON.stringify({ ok: true, value: result ?? null });
    } else { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(result);
  } catch (e) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: { message: e.message } })); }
});
server.listen(port, '127.0.0.1', () => console.log(`Taskflow acceptance preview: http://127.0.0.1:${port} (fixture model, isolated .local/dev)`));
async function shutdown() { server.close(); await ctx.taskflow.runtime.dispose(); for (const a of ctx.agents.list()) a.cancel({ kind: 'disposed' }); await Promise.allSettled(ctx.agents.list().map(a => a.whenIdle())); await ctx.fiber.dispose(); process.exit(0); }
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
