import React, { useEffect, useRef, useState } from 'react';
import { TaskSpinner } from './task-spinner.jsx';

export function QuickReplies({ api, sessionId, foreground = true, input, inputActions, focus }) {
  const [view, setView] = useState({ phase: 'idle', items: [] }), [error, setError] = useState('');
  const request = useRef(() => {});
  useEffect(() => {
    let alive = true, busy = false; setView({ phase: foreground ? 'loading' : 'idle', items: [] }); setError('');
    if (!foreground) return;
    const load = async (refresh = false) => {
      if (busy) return; busy = true;
      if (refresh) { setView(previous => ({ ...previous, phase: 'loading' })); setError(''); }
      try { const next = await api.action(sessionId, 'quick-replies', { refresh }); if (alive) { setView(next); setError(''); } }
      catch (e) { if (alive) { setView(previous => ({ ...previous, phase: 'unavailable' })); setError(e.message === 'Unsupported operation' ? 'The current backend has not loaded the suggestions feature yet; restart DSH.' : 'Could not connect to the suggestion service; try again later, or restart DSH if you just updated the plugin.'); } }
      finally { busy = false; }
    };
    request.current = load; void load(); const timer = setInterval(load, 1200);
    return () => { alive = false; clearInterval(timer); request.current = () => {}; };
  }, [api, sessionId, foreground]);
  const fill = item => {
    try {
      const draft = input?.draft ?? '';
      if (input?.phase && input.phase !== 'plain') throw new Error('Finish the current input operation before choosing a suggested reply.');
      if (inputActions?.insertText && Number.isInteger(input?.draftRev)) {
        if (!inputActions.insertText(`${draft ? '\n' : ''}${item.text}`, { start: draft.length, end: draft.length, draftRev: input.draftRev })) throw new Error('The draft has changed; please try again.');
      } else if (!draft && inputActions?.setDraft) inputActions.setDraft(item.text);
      else throw new Error('Keep the existing draft before choosing a suggested reply.');
      focus?.(); setError('');
    } catch (e) { setError(e.message); }
  };
  if (!foreground || (view.phase === 'idle' && !error)) return null;
  return <div className="tf-quick-replies-wrap">
    <nav className="tf-quick-replies" aria-label="Model-suggested replies">{view.items?.map(item => <button type="button" key={item.label} title={item.text} onClick={() => fill(item)}>{item.label}</button>)}</nav>
    {['loading', 'generating', 'busy'].includes(view.phase) && <span className="tf-reply-status tf-reply-loading" role="status" title={view.phase === 'busy' ? 'Suggestions will be generated after the current reply finishes' : undefined}><span aria-hidden="true"><TaskSpinner/></span><span>Suggesting...</span></span>}
    {(error || view.phase === 'unavailable') && <span className="tf-reply-status" role="status">{error || view.message}<button type="button" onClick={() => void request.current(true)}>Retry</button></span>}
  </div>;
}
