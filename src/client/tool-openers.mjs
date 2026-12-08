import { embedPreview } from './embedded-preview.mjs';
// DSH's documented session file grammar; keep drive colons and encode segments.
export function sessionFileAddress(sessionId, path) {
  const encode = s => encodeURIComponent(s).replace(/%3A/gi, ':');
  return `dsh-resource://file/session/${encode(sessionId)}/${path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').split('/').map(encode).join('/')}`;
}
export function createToolOpeners(ctx) {
  const browserUrls = new Map();
  const get = name => ctx.get ? ctx.get(name) : ctx[name];
  const foreground = sid => {
    const sidebar = get('sidebarRight');
    if (!sidebar?.mounted || sidebar.mounted.getSnapshot() !== sid) throw new Error('Open this task session before opening tool artifacts');
    return sidebar;
  };
  return {
    async openDocument(sid, file, { container } = {}) {
      const sidebar = foreground(sid), address = sessionFileAddress(sid, file.path), tabs = get('sidebarRightTabs');
      let claim;
      try { claim = tabs?.claim(address); } catch { throw new Error('The document preview plugin is not ready; enable it and try again'); }
      if (!claim) throw new Error('The document preview plugin is not ready; enable it and try again');
      if (container) {
        if (!sidebar.float || !sidebar.active || !sidebar.closeIn) throw new Error('This host does not support document previews in the tool area; update the host');
        const previous = sidebar.active(), expanded = sidebar.isExpanded();
        const restorePanel = () => { if (previous) sidebar.focus(previous.id); if (!expanded && sidebar.isExpanded()) sidebar.toggleExpanded(); };
        // A dedicated occurrence avoids stealing any document already opened by the user.
        sidebar.openResource(address, { revealIfOpened: false });
        const tab = sidebar.active();
        if (!tab || tab.id === previous?.id || tab.contentId !== address) throw new Error('The host did not create the document preview; please try again');
        try {
          sidebar.float(tab.id);
          restorePanel();
          return { message: 'Opened in the tool view', dispose: embedPreview({ sidebar, sessionId: sid, tabId: tab.id, container }) };
        } catch (error) { sidebar.closeIn(sid, tab.id); restorePanel(); throw error; }
      }
      // Explicit external navigation remains available to integrations.
      await sidebar.openResource(address, { destination: 'float' });
      return 'Handed to the document plugin to open';
    },
    async openBrowser(sid, url, { automatic = false } = {}) {
      const sidebar = foreground(sid);
      if (!get('sidebarRightTabs')?.get('browser')) throw new Error('The browser plugin is not ready; enable it and try again');
      if (automatic && browserUrls.get(sid) === url) return 'This address was handed to the browser plugin to open';
      sidebar.openTab('browser', { params: { url } });
      browserUrls.set(sid, url);
      return 'Handed to the browser plugin to open';
    },
  };
}
