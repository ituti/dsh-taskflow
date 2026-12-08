# Changelog

## 0.1.4 — Sub-task execution record readability fixes (2026-11-18)

- Sub-task records expand by default and show the body text, distinguishing task requirements, execution status, phase progress, model calls, model output, tool calls, tool results, and final results, with Markdown, tables, and code snippets supported.
- Compatible with Taskflow records saved by older versions: no need to rerun tasks or rewrite history; other plugins' context keeps using the host's native display.
- Inline execution records automatically save the actual model calls, public output, tool arguments, and returned results; when raw metadata exists they show the model, tool, duration, and failure status without recording the model's private reasoning.
- Strengthened phase-reporting requirements: state the step goal, actual operations, key findings or verification results, and next step; the final result is still reported only to the direct parent task.
- Detailed regression testing found and fixed the problem that real request headers carried no step number: the number is now read from the host's step events, falling back to an unnumbered hint, so "step undefined" no longer appears. Added tests for start/stop of the actually bundled client, delayed mounting, cold recovery from persisted real events, and isolation of late results from older versions.

## 0.1.3 — Automatic planning, recursive sessions, and desktop interaction fixes (2026-11-17)

- Fixed the real host's right panel `pointer-events:none` making the custom left edge unhittable; the drag handle explicitly restores events and is raised above the docked content. The suggestions area is no longer hidden while the main task is busy; it now shows a spinner wait hint and still waits for the main task to finish before generating suggestions.
- The checklist's left edge supports pointer dragging and keyboard resizing, remembers the user's width, narrows temporarily in small windows, and cleans up dragging on switch, hide, and unmount. Quick replies show a left-aligned small spinner and "Suggesting..." during first load and generation, ending when they complete or fail.
- Normal docked checklists narrow to 300px; tool context/footer, file paths, duplicate opening, and success hints were removed, previews fill the tool area adaptively, and exception retry and multi-document scrolling are kept.
- Document plugin previews are integrated into the tool panel, following resizing, floating, and scrolling; multiple files need no selection, and switching or unmounting releases only its own preview without taking over documents the user already opened.
- Added `taskflow_progress`, which saves phase progress and key results to the current item's child session; the final result is persisted before the direct parent task is notified, and late tool results are saved under their original call.
- The top-right "icon + Tasks" entry supports expand/collapse; expanding another page switches to the checklist, and the checklist can still be collapsed when the document overlay has focus.
- The left-hand list matches the prototype's bubble/expand icons, 36px row height, rounded corners, status dots, and hierarchy connectors, keeping the execution spinner and native session operations.
- Added 3–5 model-generated quick replies above the input, updated by the current conversation and task state; with context caching, failure retry, session-switch isolation, appending to the draft on click while preserving the selection, and no auto-send.
- Inline items create real record sessions after actually starting, and planning and additions never create them early; unexecuted records from older versions are kept but hidden. They nest by to-do parent-child hierarchy, and parent retries keep the original records and results of completed children.
- Before executing, the model must decide whether to decompose each medium- or high-complexity item at every layer; an existing main plan does not skip child judgments. Judgments persist per requirement version, decomposition must actually add children, and child items are judged the same way and can split grandchildren again.
- Fixed the 700-token suggestion budget causing `max-tokens` failures on reasoning models by adjusting to 4096 tokens and 60 seconds, restored nested request-header routing for cold sessions, and surfaced connection, auth/quota, output-format, and timeout causes separately.
- Markdown, Excel/Word/PPT/PDF are all opened automatically by the host document plugin, with no selection needed for multiple files; removed Taskflow's built-in Markdown reading path, fixed the injection exception for the undeclared `remote.workspaceFiles`, and made openers use the correct service injection scope. Missing plugins can be retried, polling never opens twice, and browser addresses are handed to the host browser plugin.
- Corrected tool argument reading to the SDK's `arguments`, identified real artifacts from final tool results, and prevented late results from overwriting a new view or reopening a collapsed panel.
- Executing items show a spinner icon before their names in both the checklist and child sessions, stopping on completion; other states keep their true meaning.

- Inline items also create real read-only child sessions that save the parent session's actual tool process, status, and results; historical items get their requirements and results backfilled without rerunning or extra model calls. Cold parent sessions, save-failure retries, restart deduplication, and history retention after execution ownership changes are supported.
- Clicking a session on the left opens and switches to its child list at the same time, while leaves only open; the arrow expands/collapses separately and is collapsed by default. Adding from an inline record returns to the responsible session with prefilling.
- 2026-11-17 addendum: clarifies that `parentId` means composition ownership and `dependsOn` means sequential dependency; independent design, entry-point implementation, and end-to-end verification are delegated first, and parent-child dependency deadlocks produce an actionable error.

- The left-hand main session gains a child-session count and expand entry plus hierarchy connectors; when the sidebar mounts late or is rebuilt it remounts its own session tree. Child-session panels provide a path and a way back to the parent session.
- Inline items show the session actually responsible, and details can open the execution session; completed items and real history are preserved without fabricating fake chats or rerunning.
- The entry, panel title, and sidebar guide uniformly use an empty-checkbox-plus-list-lines to-do icon; completed task status keeps the check mark.
- The entry's font, button size, and spacing align with the task-progress plugin; when a task-progress entry is detected it is shown immediately to its right, and an independent entry is restored after unmount.
- The client now uses `/api/taskflow/view` and `/api/taskflow/action`; the server registers exact Fetch routes through Connection and never occupies Gateway's shared interceptor.
- Removed the API registration's wait on the Web-only `webServer` service, relying on the host's authentication, request-body limits, and owner-only access boundary.
- RPC correlation IDs and the standard response format are preserved, validating Content-Type, JSON, method/path matching, and session ID; invalid requests never perform actions.
- Added integration regressions with a real WebServer, Connection, and browser RPC caller that reproduce the resource-fallback 405 and verify read/write, auth, Gateway coexistence, and unmount/remount.
- plan/add `tasks` and update `patch` use explicit array/object schemas; single-layer JSON strings are accepted and executed after strict validation, and bad input never reaches the ledger.
- Added the complexity-judgment tool and planning checks: business tools are gated when no short-question judgment or checklist exists; at the end of a turn there are at most two reminders and at most four planning steps, failures are surfaced in the panel, and questions and manual mode are preserved.
- Replayed real session failure arguments and added real AgentLoop regressions for missing-plan backfill, tool gating, short questions, and retry limits.
- The tool view supports horizontal drag resizing, keyboard resizing, floating and dragging, and re-docking; layout preferences are saved per session.
- Start/continue submits a persistable execution request directly, supports resuming a cold main session, keeps drafts, completed children, and blocked reports, and makes submit-failure feedback visible.
- High-complexity independent items delegate automatically; when the depth limit is reached the inline reason is shown. A real child-session tree was added on the left, navigating by direct parent-child address and keeping historical sessions on retry.
- The task ledger gains optional execution-address and session-history fields with no need to clear or migrate existing plans; the host compatibility range is unchanged.

## 0.1.2 — Task entry and RPC fixes (2026-11-16)

- The session's top-right entry became icon + "Tasks", and the panel name is now uniformly "To-do Checklist".
- Uses a dedicated `/taskflow` RPC channel to avoid taking over the host Gateway's shared `/api` interceptor and causing HTTP 404.
- Keeps host authentication and owner checks, rejects unknown RPC methods, and leaves the task data format unchanged.
- Added real-host HTTP regressions covering the old conflict, read/write, auth, Gateway coexistence, and unmount/remount.
- The client build explicitly resolves local sources, supporting repeatable builds in restricted directories.

## 0.1.1 — Plugin information fixes (2026-11-16)

- Synced the merged local and remote code, preserving both sides' commit history.
- Reorganized installation, usage entry, feature diagrams, settings, and notes following the dsh-context documentation structure.
- Added an English README; the Chinese and English plugin details each read their own README directly, with display names that include the package name.
- Synced package version, lockfile, READMEs, bilingual details, and release notes, correcting the stale unreleased status.
- The development preview reads the version from the package manifest, so an alpha version is no longer displayed.
- Kept the final release's DSH compatibility range, the old-host child-session API fix, and the existing task data format.

## 0.1.0 — Final release (2026-11-16)

- Upgraded the plugin version from 0.1.0-alpha.1 to 0.1.0 and changed the npm publish tag to `latest`.
- Changed the host requirement to `>=0.2.1-rc.3 <1.0.0-0 || >=0.2.2-0 <1.0.0-0 || >=0.2.3-0 <1.0.0-0 || >=0.3.0-0 <1.0.0-0`, removing the non-SemVer intersection display notation.
- Synced the dsh-llm / dsh-tools peer ranges and lockfile so server dependencies are no longer pinned to rc.2.
- Supports both the nested `request` of the old host child-session API and the new host's flat parameters, creating the activation in a single call so compatibility fallbacks never execute twice.
- Supports Cordis 4.0 / Schemastery 3.18 on older hosts and 4.1 / 3.19 on newer hosts, avoiding dependency-tree conflicts.
- Release validation covers host version boundaries, final-release tags, and documentation/dependency consistency; fixed development dependencies and historical acceptance records are preserved.
- Updated the README, bilingual plugin details, and development and release docs, and added how to manually check and update in the host manager.

Runtime verification is governed by `docs/acceptance.md` and this packaging report; a version bump does not mean npm or the marketplace has published it.

## 0.1.0-alpha.1 — Release candidate

First pre-release preparation; npm, GitHub Release, and marketplace listing have not been performed.

- An independent persistent task ledger with stable IDs, incremental adjustment, dependencies, and version constraints.
- Recursive delegation by complexity, bounded by depth and concurrency; the direct parent session is notified on completion.
- Hierarchical navigation, details, filtering, collapsing, and an on-demand left-hand tool view, reusing the PRD styles.
- Source split by domain, scheduling, storage, host adaptation, and client components.
- Tightened the npm package scope and added bilingual details, a PNG icon, screenshot declarations, and license attribution.
- Added generated-artifact consistency, release metadata, real installation package, and CI checks.

The target host is only DSH 0.2.2-rc.2. The fixed-response model AgentLoop and client tests cover the main flows; a full profile, real models, and third-party tools still need acceptance.
