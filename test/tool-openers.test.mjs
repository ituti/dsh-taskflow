import test from 'node:test';
import assert from 'node:assert/strict';
import { createToolOpeners, sessionFileAddress } from '../src/client/tool-openers.mjs';

test('Host plugin opening: native file addresses, format plugin detection, foreground session isolation, and browser parameters', async () => {
  const calls = []; let sid = 'parent', supported = true;
  const opener = createToolOpeners({ sidebarRight: { mounted: { getSnapshot: () => sid }, openResource: (...a) => calls.push(a), openTab: (...a) => calls.push(a) }, sidebarRightTabs: { claim: () => { if (!supported) throw new Error('unclaimed'); return { kind: 'text' }; }, get: () => supported } });
  const path = 'C:\\workspace\\导入 #?%.docx';
  await opener.openDocument('parent', { path }); assert.deepEqual(calls.pop(), [sessionFileAddress('parent', path), { destination: 'float' }]); assert.match(sessionFileAddress('parent', path), /\/%E5%AF%BC%E5/); assert.match(sessionFileAddress('parent', path), /%23%3F%25/);
  await opener.openBrowser('parent', 'https://example.com'); assert.deepEqual(calls.pop(), ['browser', { params: { url: 'https://example.com' } }]);
  sid = 'other'; await assert.rejects(opener.openDocument('parent', { path }), /Open this task session/); assert.equal(calls.length, 0);
  sid = 'parent'; supported = false; await assert.rejects(opener.openDocument('parent', { path }), /document preview plugin is not ready/); await assert.rejects(opener.openBrowser('parent', 'https://example.com'), /plugin is not ready/);
});

test('All documents preview through the host without touching an uninjected remote.workspaceFiles or documentPreviews', async () => {
  const calls = [], claimed = [];
  const services = { sidebarRight: { mounted: { getSnapshot: () => 'p' }, openResource: (...args) => calls.push(args) }, sidebarRightTabs: { claim: address => { claimed.push(address); return { kind: 'text' }; } } };
  const opener = createToolOpeners({ get(name) { assert.ok(name in services, `cannot get property ${name} without inject`); return services[name]; } });
  for (const ext of ['md', 'markdown', 'xlsx', 'xls', 'csv', 'tsv', 'doc', 'docx', 'ppt', 'pptx', 'pdf']) {
    const file = { path: `output/preview.${ext}` };
    assert.equal(await opener.openDocument('p', file), 'Handed to the document plugin to open');
    assert.deepEqual(calls.at(-1), [sessionFileAddress('p', file.path), { destination: 'float' }]);
  }
  assert.equal(calls.length, 11); assert.deepEqual(claimed, calls.map(call => call[0]));
  services.sidebarRight.openResource = async () => { throw new Error('Host preview failed to open'); };
  await assert.rejects(opener.openDocument('p', { path: 'a.md' }), /Host preview failed to open/);
});
