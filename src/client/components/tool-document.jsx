import React, { useEffect, useRef, useState } from 'react';

export function ToolDocument({ tool, file, sessionId, openers, foreground, custom = false }) {
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [hasOpened, setHasOpened] = useState(false);
  const opened = useRef(new Set()), generation = useRef(0), container = useRef(null), preview = useRef(null);
  const target = file?.path || tool.url;
  const open = async (automatic = false) => {
    const current = ++generation.current; setLoading(true); setError('');
    try {
      preview.current?.dispose(); preview.current = null;
      const result = await (file ? openers.openDocument(sessionId, file, { container: container.current }) : openers.openBrowser(sessionId, tool.url, { automatic }));
      if (generation.current === current) { preview.current = typeof result === 'object' ? result : null; setHasOpened(true); }
      else result.dispose?.();
    } catch (e) { if (generation.current === current) setError(e.message); }
    finally { if (generation.current === current) setLoading(false); }
  };
  useEffect(() => {
    setLoading(false); setError(''); setHasOpened(false);
    return () => { generation.current++; preview.current?.dispose(); preview.current = null; opened.current.clear(); };
  }, [sessionId, target, tool.id, foreground]);
  useEffect(() => {
    const key = `${sessionId}:${tool.id}:${target}`;
    if (!openers || !foreground || custom || !target || tool.phase !== 'ready' || tool.autoOpen === false || opened.current.has(key)) return;
    opened.current.add(key);
    void open(true);
  }, [sessionId, tool.id, tool.phase, tool.autoOpen, target, foreground, openers, custom]);
  return <div className="tf-document-view">
    {(error || (tool.autoOpen === false && !hasOpened && !loading)) && <div className="tf-document-actions">{error && <p role="alert" className="tf-error">{error}</p>}<button className="btn small outline" disabled={!openers || !foreground || loading} onClick={() => void open()}>{error ? 'Retry opening' : 'Open preview'}</button></div>}
    {loading && <p role="status" className="tf-preview-loading">Opening preview…</p>}
    {file ? <div ref={container} className="tf-document-preview-target" aria-label={`${file.path} document preview`}/> : <div className="notice">{`Web operations are performed by ${tool.sourceTool || 'the browser tool'}. The browser view opens the same address; login state and page progress are managed by the corresponding browser plugin.`}</div>}
  </div>;
}
