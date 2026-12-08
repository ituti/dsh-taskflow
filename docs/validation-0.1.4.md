# 0.1.4 Detailed Test Verification Record

Date: 2026-11-18. Below is the test snapshot of the local fix package before the 0.1.4 release. It has since been published to npm; the stable release code is `61740612507aee65656dc016f0e9ed470d5cfa92`, tag `v0.1.4`, and Windows/Ubuntu CI passed. The stable package only adjusted the release notes documentation, and the running code is identical; the final SHA-256 is `e13e319c9b8dbff6e236482f5fa275e79ca823e5ba24da588c2a74db91d6e1f4`, and anonymous download, standalone production install, and registry-package AgentLoop verification passed. The historical local acceptance package hashes are kept below.

## Results

This round added 4 regressions, and all 71 tests passed; the final archive passed 20 server-side integration tests and 4 execution-record client tests on each of the three exact host versions. Read-only rendering replay of 48 real recorded sessions and 165 execution records on this machine passed, and the 35 files in the final desktop installation are byte-for-byte identical to the archive.

One real issue was found and fixed during testing: real `request/header` does not carry `step`, so the old implementation could show "starting step undefined model call". It now reads the number from the earlier `step/start`; when no number is available it shows "starting model call". Verified with legal host session events and cold recovery after persisting to disk.

## Verification Matrix

| Scope | What was checked | Result |
| --- | --- | --- |
| Execution record display | Default expansion, manual collapse/expand, records from older tasks, Markdown tables/code, model name | Pass |
| Actually packaged client | Loads the generated `client.js`, reusing host React, native SlotCore and the module loading protocol, and actually mounts the DOM | Pass |
| Lifecycle | 3 consecutive enable/unmount rounds, with no accumulation of slots and styles; native components appearing late, being replaced, and restored on unmount | Pass |
| Display isolation | Other plugins, internal persistent plans, and blank records keep native rendering without taking over their body | Pass |
| Content safety | Raw HTML is not executed and dangerous links are not generated; model private reasoning is not copied into inline records | Pass |
| Real event persistence | Model public output, request metadata, tool arguments, failure results, actual elapsed time, and stage tables are persisted through the host Session | Pass |
| Cold read and idempotency | After closing the context, read from JSONL with identical body and metadata; re-sending the same source event does not double-record | Pass |
| Stale result isolation | After changing task requirements and re-executing, late results of old calls do not mix into the new attempt; new progress is saved normally | Pass |
| Progress arguments | Empty content, whitespace-only, and content over 16000 characters are rejected, and wrong task ownership is rejected | Pass |
| Parent/child result ownership | Process stays in the current child session, and the parent task only receives the final summary; no early notification before the final result is persisted | Pass |
| Hierarchy and scheduling | Sessions are created per actual execution with correct parent/child/grandchild addresses; recursive decomposition, concurrent waiting, continuing blocked tasks, and retries preserving history | Pass |
| Other feature regression | Suggested replies, entry toggling, checklist resizing, tool preview, RPC authentication and 405 regression, persistent tasks preserved across turns | Pass |

## Exact Host Compatibility

| Host version | Server-side integration | Actually packaged client and native SlotCore |
| --- | --- | --- |
| 0.2.1-rc.3 | 20/20 | 4/4 |
| 0.2.2-rc.2 | 20/20 | 4/4 |
| 0.2.2-rc.3 | 20/20 | 4/4 |

Integration tests use the real DSH AgentLoop, Session, persistence, and Connection services, with a fixed-response test adapter as the model. Client rendering uses React and jsdom; this is not equivalent to full native window visual acceptance, nor does it prove the planning and reporting quality of real vendor models.

## Local Record Replay and Installation

- At check time, the task ledger contained 11 plans and 87 items, referencing 48 recorded sessions; all 48 corresponding persistent logs were found.
- Using the client installed in desktop, all 165 Taskflow records were rendered one by one, all with visible body and default expanded state, and no rendering errors or lost records were found.
- Replay only reads/extracts logs in memory and renders them, without calling production models or the backend, and does not save user session bodies to the repository. The source logs and task ledger hashes are identical before and after replay.
- Before installation, the existing plugins, profile manifest/lockfile/host configuration, and task ledger were re-backed up. Earlier backups and the current ledger already had cross-time differences from task completions and requirement updates, and the old ledger was not used to overwrite the current state.
- This round's fix package was installed via the host CLI, and the 35 files are byte-for-byte identical; the host configuration, other direct plugin specs and installed package metadata, and the task ledger before and after this round's installation are all consistent.
- Package size is 113721 bytes, and 375899 bytes unpacked; the standalone production install and AgentLoop test of the actual tgz passed. 12 version boundary checks passed.
- Final package SHA-256: `a267bae320cda4b2b2be3ad476f6cab9cd78cc7c218c10c3e27e0da2220540d3`.
- This round's backup and full report directory: `C:/Users/Administrator/Documents/Codex/2026-11-18/dsh-taskflow-0.1.4-execution-record-1794972298354/`.

The running DSH was not forcibly restarted by the tests. Only after saving work and restarting can it be confirmed that this round's backend fix is loaded; visual acceptance of the native desktop window has not yet been completed. The source and package have been updated locally, and this round did not push to GitHub or publish to npm.

## Reproduction Commands and Evidence

```powershell
npm run check
npm run check:package
npm run check:hosts
```

The new regressions are in `test/execution-record.test.mjs` and `test/inline-sessions.test.mjs`. The build package and host reports are in `dist/package-report.json` and `dist/host-report.json`. This round's full logs and read-only replay statistics are stored in `validation/` within the backup directory, and the install verification result is `installation-report.json`.
