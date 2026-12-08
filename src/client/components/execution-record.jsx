import React, { useState } from 'react';
import { MarkdownPreview } from './markdown-preview.jsx';

// Legacy records (saved before the English UI) persisted Chinese summary labels; match them
// for display only. These are data keys, not UI copy, and must stay as-is for backward compatibility.
const LEGACY_ALIASES = { "\u6A21\u578B\u8C03\u7528": "model-call", "\u6A21\u578B\u8F93\u51FA": "model-output", "\u5DE5\u5177\u8C03\u7528": "tool-call", "\u5DE5\u5177\u7ED3\u679C": "tool-result", "\u4EFB\u52A1\u8981\u6C42": "requirements", "\u6700\u7EC8\u7ED3\u679C": "result", "\u5DF2\u5B8C\u6210": "result", "\u6267\u884C\u72B6\u6001": "status", "\u6267\u884C\u8FDB\u5C55": "progress" };
const labels = { requirements: 'Requirements', status: 'Status', progress: 'Phase progress', 'model-call': 'Model call', 'model-output': 'Model output', 'tool-call': 'Tool call', 'tool-result': 'Tool result', result: 'Final result', process: 'Execution record' };

// Legacy logs retain their original durable content; presentation needs no rewrite.
export function executionRecord(data) {
  const source = data?.source, summary = source?.summary;
  if (source?.kind !== 'taskflow' || typeof summary !== 'string' || !/^T-\d+\s/.test(summary)) return null;
  const text = (data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
  if (!text.trim()) return null;
  const alias = Object.entries(LEGACY_ALIASES).find(([key]) => summary.endsWith(key))?.[1];
  const detail = source.record ?? {};
  const category = detail.category in labels ? detail.category : alias ? alias
    : /(^|\s)(requirements)$/i.test(summary) ? 'requirements'
      : /(final result| completed)$/i.test(summary) ? 'result'
        : /^(Tool call: |\u6267\u884C\u5DE5\u5177：)/.test(text) ? 'tool-call'
          : /(^|\s)status$/i.test(summary) ? 'status'
            : /(^|\s)progress$/i.test(summary) ? 'progress' : 'process';
  return { ...detail, taskId: summary.match(/^T-\d+/)[0], category, text, categoryLabel: labels[category] };
}

function formattedJson(text) {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return null; }
}

export function ExecutionRecord({ data }) {
  const record = executionRecord(data), [expanded, setExpanded] = useState(true);
  if (!record) return null;
  const { text, category, categoryLabel, taskId } = record;
  const tool = record.tool || text.match(/^(?:Tool call: |\u6267\u884C\u5DE5\u5177：)([^\n]+)/)?.[1];
  const input = category === 'tool-call' ? text.replace(/^(?:Tool call: |\u6267\u884C\u5DE5\u5177：)[^\n]*\n?/, '') : null;
  const json = input === null && category === 'tool-result' ? formattedJson(text) : null;
  return <section className="tf-execution-record" data-taskflow-record={category}>
    <button type="button" className="tf-record-heading" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      <span className="tf-record-marker" aria-hidden="true">{category === 'tool-call' ? '↗' : category === 'tool-result' ? '↙' : '•'}</span>
      <strong>{categoryLabel}</strong><span className="tf-record-task">{taskId}</span>
      {tool && <code>{tool}</code>}{record.status === 'failed' && <span className="tf-error">Failed</span>}
      {Number.isFinite(record.durationMs) && <span className="tf-record-duration">{(record.durationMs / 1000).toFixed(1)}s</span>}
      <span className="tf-record-chevron" aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
    </button>
    {expanded && <div className="tf-record-body">
      {record.model?.provider && record.model?.model && <p className="tf-record-model">{record.model.provider} / {record.model.model}</p>}
      {input !== null ? <pre aria-label="Tool call arguments"><code>{formattedJson(input) ?? input}</code></pre>
        : json !== null ? <pre aria-label="Tool result"><code>{json}</code></pre> : <MarkdownPreview text={text} label="Execution content"/>}
    </div>}
  </section>;
}

// Wrap only our persisted records. Other producers retain their live host renderer.
export function registerExecutionRecords(ctx) {
  const slots = ctx.slots, seat = 'conversation.chat.node';
  if (typeof slots.entries !== 'function' || typeof slots.subscribe !== 'function') return;
  ctx.effect(() => slots.inject(seat, () => {
    const ours = new Set(); let original, remove, disposed = false;
    const refresh = () => {
      if (disposed) return;
      const entry = slots.entries(seat).find(candidate => candidate.options.key === 'context' && !ours.has(candidate.component));
      if (entry === original) return;
      original = entry; remove?.(); remove = undefined;
      if (!entry) return;
      const Original = entry.component;
      function RecordOrContext(props) { return executionRecord(props.node?.data) ? <ExecutionRecord data={props.node.data}/> : <Original {...props}/>; }
      ours.add(RecordOrContext);
      remove = slots.register({ name: seat, key: 'context', priority: (entry.options.priority ?? 0) - 1, locale: entry.locale, inject: entry.inject }, RecordOrContext);
    };
    const unsubscribe = slots.subscribe(seat, refresh); refresh();
    return () => { disposed = true; unsubscribe(); remove?.(); };
  }));
}
