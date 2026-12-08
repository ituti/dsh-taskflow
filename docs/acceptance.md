# 0.1.4 Subtask Execution Record Fix Verification (2026-11-18)

Release status: 0.1.4 is published to npm, and `latest` points at that version. The anonymous download hash of the published package matches the final candidate (`e13e319c9b8dbff6e236482f5fa275e79ca823e5ba24da588c2a74db91d6e1f4`); the standalone production install and the registry-package AgentLoop test passed; Windows/Ubuntu CI passed. Below are the test records from each round before release; their local package hashes differ from the final package, which only adjusted the documentation, while the running code is identical. The marketplace PR is #16424 and has not yet been merged.

## Second Round Detailed Verification

- All 71 tests passed; the final actual tgz passed 20 server-side integration tests and 4 actual packaged client/native SlotCore tests on each of the three exact hosts.
- Found and fixed a real issue where real request headers do not carry a step number, causing "step undefined"; added cold-read of legally persisted session events, duplicate events, late results arriving after an update was requested, actual client 3-round enable/disable, and delayed component mounting regressions.
- Read-only replay of 165 records from 48 recorded sessions on this machine: all can be expanded and displayed with no rendering errors; the source logs and ledger were not modified by the replay.
- Updated the desktop installation and byte-for-byte verified 35 files; the configuration, other direct plugin specs/metadata, and the ledger before and after this round's installation are identical. The running DSH was not forcibly restarted. For the detailed matrix, final package hash, and evidence directory, see [validation-0.1.4.md](validation-0.1.4.md).

## First Round Verification Record

- Root cause: Taskflow's real persistent records are stored as `user/message` with `source.kind=taskflow, form=notice`, and the host's native context component collapses them by default, so child sessions only showed "Context injection · taskflow · T-002 execution process". The content was saved but not displayed directly.
- Wrapped the native component using the public `conversation.chat.node` `context` slot, expanding by default only for Taskflow records that carry a task ID; compatible with existing records, does not rewrite history, and does not fabricate model messages. Other context keeps native rendering, covering native component reload and restoration after plugin unmount.
- Inline records save model calls, public output, tool inputs and results; they save the original model, tools, actual elapsed time, and failure metadata. Only public text is copied; model private reasoning is not copied. The stage reporting prompt requires a specific goal, actions taken, findings/verification, and next step or blocker.
- `npm run check` passed 67 automated tests and 12 version boundaries; new UI regression checks default expansion/collapse, old logs, Markdown tables/code, safe rendering, and native component restoration. The real Session regression verified model output, tool elapsed time, that progress does not notify the parent task, that late results do not leak across tasks, and that the final result is persisted first.
- The standalone actual tgz production install and AgentLoop passed; the exact hosts `0.2.1-rc.3`, `0.2.2-rc.2`, and `0.2.2-rc.3` all passed, and the execution-record UI regression was additionally run against native SlotCore for all three versions. The final package and host reports are governed by `dist/package-report.json` and `dist/host-report.json`.
- UI verification is jsdom and native SDK contract regression; full desktop visual acceptance after restart has not yet been completed. This fix was not published to npm or pushed to GitHub.
- Local 0.1.4 was installed via the desktop CLI and 35 installed files were byte-for-byte verified; other direct plugin specs, installed package metadata, host configuration, and the complete task ledger all match the backup. Backup and install reports: `C:/Users/Administrator/Documents/Codex/2026-11-18/dsh-taskflow-0.1.4-execution-record-1794970361476/`. Package SHA-256: `df3e42166e97527efd4fa87075fc415d05551812f8c7c65f1e41dc11b1458239`. The running DSH was not restarted; save your work and restart to load it.

---

# 0.1.3 Auto-Planning Fix Verification (2026-11-16)

## 2026-11-17 Preview within the Tool Panel, Subtask Progress, and Entry Toggle

- Document preview moved from a separate host floating window to rendering inside the tool panel: it creates its own native resource tab and reuses host rendering, and adapts to the target viewport via the rc.2/rc.3 native overlay markers, without moving DOM or taking over tabs the user already has. Supports width resizing, floating, scroll clipping, hiding in the background, and cleanup on unmount; multiple files are previewed directly one by one, with no file or rendering-mode choice.
- Added taskflow_progress, which validates the current running task, session ownership, and version, and writes actual stage progress and key findings into the current subtask. Inline tool results are recorded under the task ownership at call time, and late results do not leak into subsequent items. Completion notifications are sent only after the child session's final result has been persisted, and saving failures are retained for retry; for inline records the parent only receives the child's final summary.
- The "icon + Tasks" in the top-right corner supports expand/collapse; other right-side pages can switch to the To-do Checklist, and the document overlay collapses correctly when it has focus but the checklist is still visible. Additional judgment is based on the actual tab visibility state, and aria-expanded is exposed.
- `npm run check` passed 65 tests and 12 host version boundaries. UI is jsdom regression of compiled components, adding coverage for host preview viewport/clipping/z-order/cleanup, preserving the original document, entry toggling, and real Session progress placement/late results/completion save ordering. The user's production window has not been restarted, and full desktop visual acceptance has not been performed; the layout adaptation here still depends on the current host's native markers.
- The actual tgz standalone production install and AgentLoop passed; the exact hosts 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 all passed. This package's SHA-256: `b5193b04646235533b649afcc1d294e38b84d822aa96896f4b89a99322fb3348`.
- Installed via the desktop CLI and byte-for-byte verified 35 runtime files. Other direct plugin specs/metadata, host configuration, and the complete task ledger all match the pre-install state, and the 8 completed results of the original imported plan are preserved. The backup and install reports are at `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-embedded-tools-1794905486418/`. The running DSH was not restarted; restart to observe the native preview effect; not published to npm or pushed to GitHub.

## 2026-11-17 Documents Automatically Use the Host Plugin Preview

- Diagnosed `cannot get property "remote.workspaceFiles" without inject`: Taskflow's built-in Markdown reading accessed an undeclared nested remote service, and the opener was moreover created in the root scope before the sidebar service injection. Changed to create the opener in the sidebar-injected scope and no longer read remote or documentPreviews.
- Markdown, Excel, Word, PPT, and PDF are all handed to the host preview plugin uniformly through native file resource addresses. Multiple artifacts are opened directly, removing the file selector and the built-in preview/source choice; the host plugin handles read permission, rendering, and loading errors. Front-session restrictions, polling deduplication, disabling auto-open, and retry on missing plugin are preserved.
- Client regression uses strict service-injection mocks that reject root-scope or undeclared service access; covers Markdown, automatic opening of multiple formats, no selector, polling deduplication, explicitly disabling auto-open, and retry after the plugin is missing. Opener regression covers 11 extensions, native URI encoding, front-session isolation, and host open failure.
- This round's UI automation uses jsdom tests of the compiled client; visual acceptance of the plugin preview in the user's full desktop window has not yet been completed.
- `npm run check` passed 61 tests and 12 version boundaries, and the actual tgz standalone production install and AgentLoop passed. The exact hosts 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 all passed; the oldest host timed out on its first recursive test and passed when rerun separately, with the first failure retained in the host-report's initialAttemptFailures field.
- Final package SHA-256: `58b803c7528f3eb608016075fa70eb35b88432dd9cd26565f9b1b813bf04825d`. Installed via the desktop CLI and byte-for-byte verified 35 files; other direct plugin specs/metadata, host configuration, and the complete task ledger all match the pre-install state, and the 8 completed results of the original imported plan are preserved.
- The backup and install reports are at `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-document-preview-1794902076038/`. The running DSH was not restarted; the new preview logic takes effect after a reload; this round did not publish to npm or push to GitHub.

## 2026-11-17 Suggestion Failure, Per-Execution Session Creation, and Recursive Decomposition

- The current requirements supersede the historical behavior below of "creating records right after planning": planning alone creates no item child sessions. Inline items create records once they actually start, and delegated items create execution sessions once they obtain an execution slot; records from older versions that were never executed keep their data and are hidden from the plugin sidebar, and are shown again when executed. Starting a lower-level item is not allowed when the parent item has not been started.
- In an isolated Context, the currently configured desktop `@deepseek-ai/dsh-llm-pi-ai@0.2.2-rc.3` was compared against the actual context of the current session for suggestions, with credentials read in memory only via a host reference: the old code returned `max-tokens` with 700 tokens and suggestions unavailable, while the new code returned `stop` with 4096 tokens and 5 valid suggestions. The suggestion helper request executes no tools or production tasks, and is not written to the session or task ledger. Cold sessions are compatible with native `request/header.header.config` routing and report by failure category.
- PlanningCheck no longer skips the decomposition decision for the current task just because a plan already exists. For medium- and high-complexity items, the model explicitly decides before execution whether to split; if splitting is needed it must actually add child items, and the basis for direct execution is persisted per task version. Child items go through the same check; retries are bounded when not converged, and inline items are saved as blocked to allow continuation.
- Automation covers planning-only session creation, per-item start, hiding unexecuted records from older versions, dynamic decomposition of two-level child sessions, grandchild items decomposing again, actual persisted parent addresses, low-complexity inline records, parent release of slots on waiting, and the judgment retry cap. `npm run check` passed 61 tests and 12 release boundaries; full host desktop visuals and real-model decomposition quality have not yet been accepted.
- The final tgz standalone production install and AgentLoop passed, and the exact hosts 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 all passed, covering the updated per-item sessions and recursive judgment flow. Package SHA-256: `750bb882e168ade810a27269772d85c2aead0f494786c40b931702f93f490300`.
- Installed to desktop and byte-for-byte verified 35 runtime files; other direct plugin specs/installed metadata, host configuration, and the complete task ledger all match the pre-install state, and the 8 completed results of the original imported plan are preserved. The backup and install reports are at `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-execution-fix-1794898723451/`. The running DSH was not restarted; it takes effect after a reload; not pushed to GitHub or published to npm.

## 2026-11-17 Prototype Sidebar, Smart Quick Replies, and Inline Hierarchy

- Generated the sidebar row, child connector, status dot, and suggestion button CSS directly from the PRD. Component regression checks 36px row height, 12px border radius, chat bubble SVG, expand/collapse, completion marker, and restoration on unmount; preserves the earlier execution spinner behavior.
- Creates the pending-execution inline record right after planning, so the real Session.header.parentSession is consistent with the To-do Checklist's three-level relationship; it is not flattened when a delegated parent session has not been created, and is created once the parent is ready. Parent retry preserves the actual results and original records of completed child items.
- Suggestions are returned 3–5 items via a deterministic adapter over the real LLM SDK, covering context updates, concurrency deduplication, no automatic retry on failure, manual retry, cancellation when busy, isolation when switching sessions, cold-session routing restoration, closing read-only handles, and disabling. The composer slot regression checks that suggestions are appended without auto-sending, preserving the original draft and referenced version protection.
- Browser access to the local preview was rejected by the permission check, so browser or full desktop visual acceptance was not completed this round. Automated UI is jsdom, which is not treated as equivalent to a real-machine screenshot; the host matrix and final package results are governed by the dist reports.
- Final verification: `npm run check` passed 57 tests and 12 release version boundaries; `check:package` passed the actual tgz standalone production install and AgentLoop; `check:hosts` passed on 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3. The quick-reply tests ran simultaneously across the three exact host fixtures; the model uses a deterministic adapter, so the quality of real vendor responses has not yet been accepted.
- Installed the local 0.1.3 fix package via the desktop CLI and byte-for-byte verified 35 installed files. Other direct plugin specs and installed package metadata, host configuration, and the complete task ledger match the pre-install state; the 8 completed results of the original imported development plan are preserved. The backup and install reports are at `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-sidebar-replies-1794894760192/`.
- This install package's SHA-256: `41999952ec6433be9623cdaf3525c55c91d667b49d41904a460ce31f26c9ee95`. The running DSH was not restarted; the new logic takes effect after a reload. This round did not publish to npm or push to GitHub.

## 2026-11-17 Tool Artifact Preview and Execution Status

- Markdown is read in pages through the host-authorized file API, with preview, source, and refresh; covers tables, code blocks, dangerous links, and raw HTML. Excel, Word, PPT, and PDF invoke the host preview plugin using explicit file paths; browser tools are handed to the host browser plugin, with no additional iframe built.
- Covers front-session restrictions, missing plugin, polling deduplication, file version changes, failure results, late results, and races after manual collapse. When a terminal script does not return a structured file path, the model needs to call taskflow_open_view to provide the real path.
- The checklist and the left-side child sessions show "In progress" and a spinning icon based on the running state of the persistent ledger; they stop when awaiting children, resume when execution resumes, and stop when completed. The state updates about every 1.2 seconds; the reduce-motion setting keeps a static icon.
- 52 automated tests, 12 version boundary checks, and the actual tgz standalone install check passed. The real tool pipeline, AgentLoop, and HTTP RPC regressions passed on the exact hosts 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3; old host tests run against their single-call API, and new hosts against the batched-call API. The reports and the final tgz are bound by SHA-256.
- UI automation uses jsdom; the display of the documentation plugin with real models and in the user's full desktop window still needs acceptance after reload.

## 2026-11-17 Imported Development Session Hierarchy Regression

- Follow-up requirement update: inline items also need child sessions. Added real read-only record child sessions, while actual execution remains in the parent session, saving process, status, and results; backfilling history only copies existing requirements and results and does not fabricate historical process. The entries below saying "no chat for inline" describe the investigated state before this fix.
- The left side is collapsed by default; clicking a session opens it and switches to its children, leaves only open; the arrow toggles separately. Covered for main session, child session, host row rebuilding, and that clicking does not navigate repeatedly.
- Persistence regression covers backfilling a cold parent session that has no Agent, single catalog, read-only one-shot identity, deduplication on reload, not fabricating "created" on write failure, and stable-ID retry; the real AgentLoop regression also verifies that inline tool output enters the record.
- Final check: 48 tests passed; the actual archive standalone production install, AgentLoop, and HTTP RPC verification passed; the exact hosts 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 all passed. Install package SHA-256: `0d37eae203a79df9400c0462517364eea5e5c480ec06c9fce21916faa8518969`.
- Installed the local 0.1.3 fix package via the desktop CLI and byte-for-byte verified 32 files; other direct plugin specs and installed package metadata, host configuration, and the task ledger match the pre-install state. The 8 completed results of the original imported development plan are preserved. The running DSH was not restarted, and no production visual acceptance was performed; the new logic and history backfill take effect on the next load.
- The offline HTML prototype simultaneously shows the inline record child session, the read-only note, adding back from the parent session, and clicking the left side to open and switch to children; jsdom verifies that refresh rendering does not generate records repeatedly.
- Production read-only check: the main session catalog, the child session's persisted header, and the task ledger's execution address are consistent, and a two-level "main session → recon → verify/save" relationship actually exists; no case of spawn losing parentSession was observed.
- Historical investigation: the original planning parameters for design, entry, and overall verification were explicitly medium, independent=false, inline, reusing the recon or save session and already completed. The previously missing chat came from the planning choice, not from an activation failure. This time, record child sessions are backfilled per the latest requirements, preserving existing results without rerunning tasks.
- The original plan wrote stage ordering as parentId, and the second call also depended on ancestor completion, triggering a cycle error. Clarified the difference between parentId/dependsOn, examples of sibling stages, and the delegation rules for independent artifacts, and improved the error hint for ancestor dependencies. The real model still needs to judge by actual complexity, and the prompt does not guarantee a chat for every item.
- Completed the main session's expansion count, child/grandchild session connectors, session path, and back-to-parent per the prototype; regression covers host HoverCard wrapping, delayed slot mounting, row rebuilding, expand/collapse, and navigation to the direct parent address.
- Automation replays six sibling delegated stages and asserts that all parent addresses are the main session; mixed inline/delegated history replay checks the real execution addresses, and this round additionally adds real persisted record child sessions and current-session filtering.
- The desktop sidebar check is based on the static source of the locally installed rc.3 build; automated UI uses jsdom, and scheduling uses fixed responses. The production window was not operated, nor was it treated as completed desktop visual acceptance.

- Corrected the attribution in the Qoder session report: the tasks in all six plan calls were strings, and the SDK's json author type compiles into a node with no type constraint; no GUI dropping of fields was observed.
- Tool declarations changed to explicit array/object schemas; single-layer JSON strings are parsed before defineTool's strict validation, while multi-layer encoding, malformed JSON, unknown fields, and wrong types are rejected, and the domain transaction remains the only write entry point.
- The model can directly create a complex task plan, or explicitly judge via taskflow_assess that a short Q&A needs no checklist; business tool checks, at most two supplementary reminders before finishing, and the four-step cap are separately and independently checked against actual ledger writes. Insufficient information allows asking questions; autoPlan=false adds no gating or retries; an existing plan is not rebuilt.
- When there is no plan and retries are exhausted, the panel shows the failure reason. Check state is kept only in-process, and the checklist still uses the original persistent ledger without retroactively rewriting past conversations.
- Added real AgentLoop integration scenarios and strict tool-execution replay; these use a repeatable model adapter and cannot replace acceptance of the user's real provider quality after a desktop reload.
- The final install package and compatibility results are governed by the dist reports bound to the same SHA-256.

---

# 0.1.3 Fix Verification (2026-11-16)

- On a running desktop backend, an unauthenticated POST was observed against `/taskflow/view` returning `405 / Allow: GET, HEAD`; `/api/taskflow/view` returned 401, indicating the shared API has entered the authentication layer.
- When the root path does not reach the task RPC, it falls into a resource fallback that only allows GET/HEAD. Registration was changed to the Connection's exact `/api/taskflow/view` and `/api/taskflow/action`, relying only on the connection service and not registering a shared interceptor.
- The entry and panel titles use an icon of three empty checkboxes plus a list line; the completion marker remains separate.
- The user has confirmed that the icon displays correctly after the local install and the 405 is gone and the panel works properly. Subsequent entry style revisions still need to be observed after a desktop reload.
- The entry is aligned with the installed dsh-todo-progress 1.2.3, inheriting the font, 12px font size, 30px height, 5px text-image spacing, and 17px icon. Using the entry marker inside the current session header, it places its own portal node to the right of the task progress and to the left of the original expand button; when no progress plugin is detected, a standalone entry is kept.
- Compiled-client regression covers progress plugin loading before/after, unmount and reload, multi-session isolation, click-to-open, unmount not deleting the original control, and font size/dimensions. This adjacent positioning is an adaptation to the current host DOM, not a new public host slot; fall back to the standalone entry when the markers change.
- HTTP regression uses a real WebServer, the complete Connection plugin, in-memory authentication, and a real browser RPC caller, covering the original 405, read and modify, 401/403, guest rejection, method mismatch, Gateway coexistence, and unmount/reload.
- The final package and compatibility matrix results are governed by this round's dist/package-report.json and dist/host-report.json; both reports must be bound to the same final tgz.

Historical snapshots are kept below; source fixes and isolated tests do not mean the running desktop process has loaded the new version.

---

# 0.1.2 Fix Verification (2026-11-16)

- The top-right corner of the session changed to an icon + "Tasks", and the label, panel title, and accessible name are unified as "To-do Checklist"; client regression checks the compiled component directly.
- Reproduced the 404 of the old `/api/taskflow/view` and the conflict of repeatedly registering a shared `/api` interceptor with the real HostConnectionService.
- Switched to a dedicated `/taskflow` channel, registered after waiting for connection and webServer; HTTP regression covers startup order, read, modify, 401 without authentication, 403 from untrusted origins, rejection of unknown methods, Gateway coexistence, and unmount/reload.
- `npm run check`: 31 tests, 12 version boundaries, and validation of client artifacts and release metadata all passed.
- Install package and exact host matrix results are in this round's `dist/package-report.json` and `dist/host-report.json`, and the reports must be bound to the same final tgz.
- The build explicitly resolves this copy's source rather than relying on the old version's source on the D drive; the user's latest locale commit and the existing task data format are preserved.

This round did not directly modify the read-only D drive repository or the production desktop profile, and did not publish 0.1.2 to npm; native desktop behavior after installation still needs real-machine verification. Historical records are kept below.

---

# 0.1.1 Release Verification (2026-11-16)

- This version includes the merged Chinese and English plugin name and description; the runtime logic, task data format, and host compatibility range follow 0.1.0.
- Synchronized the package manifest, lockfile, changelog, and release notes; the development preview reads the version number from the package manifest.
- Following the structure of dsh-context 0.85.1's documentation, rewrote the Chinese README and added an English README; the Chinese and English plugin details read README.md / README_en.md respectively, and the publish whitelist includes both documents.
- Verified that the Chinese and English READMEs and locale files inside the final tgz are byte-for-byte identical to the workspace; the screenshot paths and Markdown code blocks in the documentation were all checked.
- `npm run check` passed: 30 tests, 12 host version boundaries, and client artifact and release metadata checks.
- `npm run check:package` passed: standalone production install of the actual tgz, ModuleLoader, and fixed-response model AgentLoop verification.
- `npm run check:hosts` passed: isolated integration tests against the exact host dependencies for 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3.
- The release package contains 28 files and 49320 bytes; SHA-256: `872a167e198c7efbe99eb4735138c061034bc28a278fe8fcefdbb7d5ecfacbb1`. The reports are bound to the same final tgz.
- The development preview JSX compiled successfully. The client build source matches the original repository on the D drive file by file, handling the ancestor read restriction for the local build directory via the existing `TASKFLOW_BUILD_SOURCE`.

This round did not redo full native profile, real user model, or third-party tool acceptance; the verification boundaries marked below still apply. The final release status on npm and GitHub should be verified separately through the official channels.

The 0.1.0 and alpha records below preserve the verification snapshots from that time, and wording such as "not published" only describes the state at that time; 0.1.0 has now been published to npm.

---

# 0.1.0 Stable Release Preparation Verification (2026-11-16)

This was done in a separate writable release copy; the original D drive repository was not modified, and nothing was published to npm, pushed to GitHub, or submitted as a marketplace PR. The following automation and development acceptance records are kept separately.

- The version was set to `0.1.0`, with npm tag `latest`; the lockfile, README, bilingual details, and release validation were synchronized.
- `engines.dsh` and the required DSH peer declare a minimum of 0.2.1-rc.3, excluding 1.0.0 and its prereleases; the four-segment union requested by the user is preserved.
- The release check covers 12 host version boundaries and validates the version, tag, peering, lockfile, and README. 30 automated tests passed.
- The oldest host uses Cordis 4.0.5 / Schemastery 3.18.5, and the new baseline uses 4.1.0 / 3.19.0; the runtime declaration supports both dependency sets.
- Fixed the nested request difference in the oldest host's child session API; both old and new field formats are passed at once, in a single call, without creating a second activation via retry.
- `check:package` installs the final tgz outside the repository and checks production imports, ModuleLoader, the file whitelist, and the install-package AgentLoop flow.
- `check:hosts` installs the final tgz and the corresponding exact-version host packages in isolated directories, covering 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3; each host runs the notification persistence regression and tests for model planning/inline items/spawn child session/grandchild session/structured completion/direct parent notification/second-round plan preservation. Results and package SHA-256 are in `dist/host-report.json`.

The client code and artifacts match the original repository file by file. The C drive build location of this session has an ancestor directory read restriction, so `TASKFLOW_BUILD_SOURCE` was used to read the client source from the original repository with identical contents, while artifacts and test temporary files were written to the release copy; the official build reads from the project itself by default. Page functionality and the task ledger schema are unchanged.

These results do not mean every version within the full support range has been tested, nor that native Web/desktop profiles, real models, or third-party tools have completed acceptance. The original dates of the historical screenshots and records below are preserved, and the fixed model tests are not relabeled as real-machine production acceptance.

---

# Development Acceptance Record

Acceptance date: 2026-11-14. Version: 0.1.0-alpha.1. Target: DeepSeek Harness 0.2.2-rc.2. The following distinguishes what has been verification-run from what still requires host real-machine acceptance.

## Automation

`npm run check` builds the client and runs the Node tests. All 29 tests passed (including all owner RPC boundary regressions added before release). Current test coverage:

- Core task service: plan cannot be wholly overwritten, stable IDs, complexity decisions, adding to current/designated parent, ambiguity rejection, dependency and cycle validation, version isolation, direct completion, cancel, reopening ancestors, subtree permissions, concurrent additions, and task ordering.
- Persistence: cold file recovery, pausing incomplete tasks, not overwriting corrupted state, second-writer rejection, and notification retention.
- Scheduling: single-concurrency queue, per-item notifications, parent release of slots on waiting, grandchildren notifying only the direct parent, inline fallback at the depth cap, and deadlock regression between inline child tasks and pending items.
- Client: compiled modules mount in jsdom, slot keys, parent addition instructions, this-session input, task navigation, tool portal mounting, and cleanup on session switch.
- Owner RPC: anonymous, missing browserPeer, and external guest rejection; bound browser and explicit owner can access.
- **Real DSH rc.2 integration**: loads the released Cordis / AgentLoop / Session JSONL / Subagents / Spawn, implemented model calls to the planning tool, inline execution, real child sessions and grandchild sessions, structured results, and direct parent notification persistence; the second-round message does not change the original plan.

The model integration uses a deterministic test adapter, does not consume real model APIs, and is not equivalent to evaluating real model planning quality.

## PRD Style Calibration

The baseline is `docs/prototype/dsh-taskflow-prd.html`, and the original file is kept unchanged. The task panel, tool window, and detail dialog synchronize its CSS and SVG icons directly, with selectors scoped; the acceptance shell reuses the prototype layout CSS, fonts, and color tokens. The prototype can be opened directly at `/prototype` for comparison.

Actual browser DOM measurements at 1440×960 are as follows (decimals are browser font and border rounding values):

| Item | Prototype | Current page |
| --- | --- | --- |
| Left session sidebar | 238px | 238px |
| Center workspace | 890px | 890px |
| Right task panel | 312px | 312px |
| Session title bar | 76px | 76px |
| Task navigation tab bar | 38px | 38px |
| Task title and progress area | 91.167px | 91.167px |
| First completed task row | 62.760px | 62.760px |
| Task checkbox | 15×15px, 4px border radius | Same |
| Input card | 112px high, 28px border radius | Same |

When the tool is expanded, the measured tool is at x=238px with a width of about 427.2px, and the conversation at x≈665.2px, confirming the tool is on the left of the session; after closing, the full conversation width is restored. The tool header is 38px and the browser toolbar 42px. Details use a modal dialog styled after the prototype, preserving the add, modify, continue, cancel, and reorder operations.

The browser has checked 390×844, 720×960, 1000×820, 1440×960, and the dark theme. At ≤790px, the session list, current session, and task navigation switch via three tabs; at ≤1080px, the expanded tool and the conversation switch in display. At 390px, clicking "Add child item" from the task detail correctly returns to the conversation and pre-fills `add one under T-002`.

## Flow and Screenshots

Verified in the standalone acceptance environment at `http://127.0.0.1:4173`:

1. The first goal generates the right-side persistent task tree via the model tool.
2. Sending a continue instruction creates a real child session; on completion the task is checked and the main session receives a notification.
3. After restarting the service and refreshing, the plan UUID, stable task IDs, completion status, and existing messages are preserved. The service was restarted many times during this styling change, and the same plan and three tasks were still preserved.
4. The local page is displayed in an iframe on the left of the session, and closing it restores the full conversation; tool state is isolated per session.
5. Task addition, filtering, light/dark themes, narrow-screen areas, and conversation/tool switching.

- [Desktop](screenshots/desktop.png)
- [Desktop with browser on the left](screenshots/desktop-tool.png)
- [Dark theme](screenshots/dark.png)
- [Task details](screenshots/task-detail.png)
- [Mobile conversation](screenshots/narrow.png)
- [Mobile hierarchical tasks](screenshots/narrow-tasks.png)
- [Small tablet with tool](screenshots/narrow-tool.png)

The screenshots show the development shell labeled "fixed-response model", and the content comes from the local acceptance ledger, differing from the seven preset tasks in the PRD. The full DSH native UI did not run in this shell; only the plugin's own components and the acceptance layout were style-compared, and this cannot promise that all host windows look the same.

No error / warn logs were observed in this round of browser checks. When the task filter is "Completed", only T-001 is shown; after collapsing T-002, T-003 is hidden, and it is restored after expanding.

## Release Candidate Package Verification

The source is layered as domain/application/storage/server/client, and the package keeps only runtime artifacts. `npm run check:package` installs the actual tgz into a temporary standalone directory outside the workspace, verifies production peer resolution, the server entry, ModuleLoader, absence of dev dependencies, and absence of prototype/JSX/scripts, and runs the real DSH AgentLoop integration test against that install. The report and SHA-256 are in dist; it is not equal to a full user profile install. Linux/Windows CI is configured, but remote results have not yet been obtained.

## Still Requires Verification Before Installation

- Installing the `.tgz` in the user's full DSH desktop/Web profile, automatic loading of client dependencies, and native left/right sidebar and window layout.
- The quality of real user model auto-planning and multi-round natural-language adding, removing, and modifying.
- Name mapping, execution capability, and dedicated renderers for installed browser, editor, terminal, and third-party plugins.
- Third-party web CSP / X-Frame-Options, authenticated sessions, and automated browser control; by default an iframe cannot guarantee every page is embeddable.
- Host versions newer than rc.2; this version's engines explicitly pins rc.2, and untested versions are not declared compatible.

The user's existing DSH profile was not modified, and nothing was pushed to GitHub or published to the marketplace.


## 2026-11-16 Tool Interaction and Blocked Recovery Fix

- The tool view adds horizontal pointer/keyboard resizing, floating, title bar dragging, floating size adjustment, and re-docking; layout is saved per session. Closing, switching sessions, and unmounting all clean up the portal and pointer listeners.
- Start/continue submits the execution request directly to the persistent main session via the authenticated RPC without overwriting the user's draft; submission feedback and failure reasons are shown. Complex independent items are delegated automatically, and if the depth cap is reached, inline execution is kept and the reason is displayed.
- The left side shows the child sessions and grandchild sessions actually created under the main session; the address includes the direct parent session, retries preserve historical executions, and sessions that were merely reserved but failed to activate are not shown.
- `npm run check` passed 43 tests; JSDOM covers layout operations, hierarchy navigation, blocked reasons, continue requests, and cleanup on unmount. The real AgentLoop covers recovery of a parent task after being blocked, preservation of completed child items, grandchild session re-execution, and model routing recovery for a cold main session.
- This round did not operate the user's production session or resolve external business prerequisites for the user; full desktop visuals and real user model behavior still need to be observed after a reload. The final package and exact host test results are governed by `dist/package-report.json` and `dist/host-report.json`.


## 2026-11-17 Compact Checklist and Tool Preview Layout

- The normally docked active To-do Checklist uses a 300px column width, preserving the left column's width; when switching to other pages, hiding, going fullscreen, or floating, its own adaptation is removed without modifying the host's saved layout preferences. The host has no public per-page width setting, so a layout adaptation limited to the active checklist is used; this mode hides the host's shared right-column resize bar, and the tool area can still be resized and floated.
- Removed the tool context, footer, visible file path, duplicate open, and success toasts; the tool title shows only the tool type and task number. Document preview uses the remaining height and a 4px margin, with multiple files scrolling vertically. The host preview's file path is hidden only within this plugin's embedded overlay, and format-specific operations are preserved.
- Preserved the loading state, load failure reason and retry, and the manual entry when auto-open is explicitly disabled; after a successful open the manual button is hidden.
- Compiled-client regression covers removal of the toast, preview path hiding, manual and retry entries, column width adaptation in normal/hidden/fullscreen/floating states, and left-column size changes. Full desktop visuals need to be confirmed after restarting DSH; this round does not restart the host automatically.

This round's verification: `npm run check` passed 65 tests and 12 version boundaries; the standalone archive production install and AgentLoop passed, and the three exact host versions `0.2.1-rc.3`, `0.2.2-rc.2`, and `0.2.2-rc.3` passed. Package SHA-256: `b9487bc2ae2921b3e420ec9a88b23b15b000af79833adb543f2c1b9a665880d9`.

Installed to desktop, and the 35 installed files match the archive one by one; other direct dependency declarations and their install metadata, and the cordis and compatibility configuration, all remain unchanged; the ledger is exactly the same as the pre-install backup, and the target plan's 8 completed tasks are preserved. Install report and backup: `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-compact-layout-1794906575931/`. DSH was not restarted, and runtime reload and actual desktop visuals still need to be confirmed; not published to npm or pushed to GitHub.


## 2026-11-17 Checklist Left-Edge Resize and Suggestion Loading Hint

- The checklist is 300px by default, with pointer dragging at the left edge, left/right arrow keys and Home/End, a range of 280px to 720px, and 400px reserved for the main content. The width is saved independently in browser local storage; shrinking the window temporarily limits the displayed width, and the preference is restored afterward.
- Dragging uses pointer capture and an overlay, and continues to respond when crossing the tool preview area; pointercancel, blur, hiding, fullscreen, floating, and unmount all end the drag and release listeners. The native shared right-column resize bar is hidden only when this plugin takes over the width.
- The tool area listens for parent container width changes and re-adapts as the checklist is resized. During initial request, manual retry, and model generation, suggestions show a 12px spinning icon and "Suggesting..."; they share a 780px maximum width with the suggestion area, left-edge aligned. Loading state is not shown when ready, failed, no suggestions, or background session.
- Compiled client covers real pointer directions, keyboard resizing, local preference, window narrowing and restoration, cancellation and cleanup on hiding, and loading hints for first request/model generation/success/failure. Full desktop visuals and runtime reload still need to be confirmed after saving work and restarting DSH.

This round's final package passed 65 automated tests, 12 version boundary checks, the standalone production install and AgentLoop, and verification on the three exact host versions. SHA-256: `ce30dcdfea3988105b1dd83ff00be437df190cc93bda5ca227ea8d4d93206eb6`. Installed to desktop, and the 35 files match one by one; other direct dependencies and their install metadata, host configuration, and task ledger all remain unchanged. Backup and install report: `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-checklist-resize-1794907406571/`. DSH was not restarted, and nothing was published to npm or pushed to GitHub; actual desktop visuals still need confirmation after restart.


## 2026-11-17 Real Host Event Hit and Suggestion Busy State Fix

The current file checks and process start time prove that: the latest fix package is in desktop, the client file SHA-256 matches the source build, and DSH was already started after installation, so this cannot be attributed to not restarting. In the public 0.2.2-rc.3 source, SidebarRight.module.css sets the panel to pointer-events:none and the docked content to z-level 10; the previous version's new resize bar did not explicitly restore pointer-events and was at z-level 5, causing actual mouse hits to fail. It is now changed to pointer-events:auto and z-level 30, and the overlay also explicitly restores events. Earlier tests did not include the host event-passthrough styles, and fixtures and hit-attribute regression have now been added.

The suggestion component previously returned null directly for busy, hiding the loading icon too while the main task was running. It now keeps the spinning icon and "Suggesting...", explaining via hover text that it is waiting for the main reply to complete; the original concurrency rules of the background suggestion model are kept, loading stops when generation completes or fails, and existing ready suggestions do not keep the loading icon. Busy-state regression has been added.

The client module's public source computes its resource revision from mtime/ctime/size; an identical plugin version number is not in itself a proven caching root cause. This round's desktop interface check was rejected by automatic approval, and the app access restriction was not bypassed through other tools; source fixes and test results are not equivalent to real desktop visual confirmation.

This round's final verification: 65 tests and 12 version boundaries passed, and the standalone tgz production install/AgentLoop and 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 all passed. Final package SHA-256: `78367a8a599507c5f5576620d3c431a0b3eab1188cf277d6efbd0f2b6a25fcab`. desktop was updated and 35 files verified one by one; host configuration, other direct dependencies and install metadata, and the task ledger all remain unchanged. Backup and report: `C:/Users/Administrator/Documents/Codex/2026-11-17/dsh-taskflow-0.1.3-pointer-recommendation-1794908378527/`. The host was not restarted automatically, and actual desktop interaction has not been confirmed; not published to npm or pushed to GitHub.


## 2026-11-17 0.1.3 Stable Release Preparation

This release includes the cumulative fixes above, keeping the established host compatibility range and task ledger structure. Before release, the installation documentation was updated and the same final tgz was verified; the local source, the GitHub remote commit, and the npm registry were checked separately. The limitation on full native UI verification remains, and the release does not describe static source or automated regression as accepted by the user's desktop.

Final stable candidate package: `dsh-taskflow@0.1.3`, SHA-256 `6be9f517bc46cbfb78355db6547b7daf5bef4d96100d57c42bbc4dd495835d20`; standalone production install, AgentLoop, 12 version boundaries, and the three exact host version checks passed. The 65 source tests have passed, and this round only updates release documentation; remote CI will run the full verification again. The release uses this one tgz, and the anonymous download is checked against the byte hash after release.
