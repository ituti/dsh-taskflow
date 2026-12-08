# dsh-taskflow

[English](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/README_en.md) · [Canonical README](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/README.md)

[![npm version](https://img.shields.io/npm/v/dsh-taskflow)](https://www.npmjs.com/package/dsh-taskflow)
[![GitHub stars](https://img.shields.io/github/stars/Oak-liuhj/dsh-taskflow?style=social)](https://github.com/Oak-liuhj/dsh-taskflow)

**An intelligent task-orchestration plugin for [DeepSeek Harness](https://www.deepseek.com/harness/) built around persistent task plans and multi-level child-session collaboration.**

[`dsh-taskflow`](https://www.npmjs.com/package/dsh-taskflow) organizes the goals of a main session into a task tree that persists across turns, so you can see what needs to be done, which session is doing it, and which items are already complete.

For step-by-step instructions see the [usage guide](#usage-guide), covering task planning, child-session collaboration, checklist adjustments, the tool view, and recovery from interruptions.

- **Persistent task checklist** — the model plans items according to the request's complexity and stores them in a dedicated task ledger; new conversation turns, page refreshes, and host restarts never clear the plan automatically.
- **On-demand recursive delegation** — simple items finish in the responsible session, while complex, independent items get their own child sessions; child sessions may keep splitting within the depth and concurrency limits.
- **Automatic completion notices** — once a child session returns a valid completion result, the corresponding item is checked off automatically and the direct parent session is notified, with no re-verification by the main session.
- **Incremental in-conversation maintenance** — add items under the currently executing or selected task, or name the target parent task explicitly from the main session; requirements can be changed, items cancelled, and order adjusted.
- **Hierarchical task navigation** — view the checklist, progress, execution status, and task details by hierarchy on the right, and jump to the corresponding execution session.
- **On-demand tool view** — after a browser, file, command, or plugin tool is actually invoked, its page or output can be shown on the left of the session; the tool area is closed by default.

![Task navigation and sessions](https://raw.githubusercontent.com/Oak-liuhj/dsh-taskflow/main/docs/screenshots/desktop.png)

*Historical development-acceptance screenshot (0.1.0-alpha.1) using the fixed-response model, shown to illustrate the layout; it is not a complete host screenshot of the current version. For the current version's features and verification scope, see the guide below and the [acceptance record](docs/acceptance.md).*

## Install / update

### Install in the DeepSeek Harness web or desktop app

Open **Plugins** → **Add plugin** and search for `dsh-taskflow`. If the repository `Oak-liuhj/dsh-taskflow` appears in the results, select that entry to install; if it is not found yet, install by npm package name with the CLI below.

After installation, reload the corresponding profile when the host prompts you. The plugin needs the host to provide models, tools, and `spawn` child-session capabilities; the desktop app must provide the same web rendering-layer services.

### Discover it through dsh-market

[dsh-market](https://github.com/dsh-market/dsh-market) syncs plugins from the [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) catalog. A listing request, maintainer merge, and marketplace refresh are three separate stages; submitting a PR does not mean the plugin is already searchable. The [submission record](marketplace/SUBMISSION.md) tracks the status separately.

Once the catalog listing is merged and refreshed, search for `dsh-taskflow` under **Plugins → Plugin Marketplace**, confirm the repository is `Oak-liuhj/dsh-taskflow` and the npm package is `dsh-taskflow`, check the displayed DSH compatibility requirement, and then install. If your host uses **Discover → Index sources**, you can add the marketplace's `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`. When search is temporarily unavailable, the published npm package can still be installed directly.

### Install or update with the `dsh` CLI

```sh
dsh plugin --profile web add dsh-taskflow@latest
```

The official desktop app should use its built-in plugin manager first. Use the following command only after confirming that your desktop host actually uses the `desktop` profile:

```sh
dsh plugin --profile desktop add dsh-taskflow@latest
```

Replace `web` with your actual profile name. If you installed the plugin by npm package name, you can also click **Recheck** in the plugin details, choose a compatible version, click **Update**, and restart or reload as the host prompts.

### Install a specific version or a local build

This guide corresponds to **0.1.4**, which includes automatic planning, recursive child sessions, tool-plugin previews, checklist resizing, a suggestion loading hint, and categorized execution records that expand by default. To pin this version, run `dsh plugin --profile desktop add dsh-taskflow@0.1.4`. You can query the registry's current version before installing:

```sh
npm view dsh-taskflow version dist-tags --json
```

If you already have the 0.1.4 package `.tgz`, run `dsh plugin --profile desktop add ./dsh-taskflow-0.1.4.tgz` from the directory containing the archive, then save your work and restart DSH. If you already have this version installed, you can go straight to the usage guide below.

To build it yourself, run the following in the **source directory that contains the fixes above**:

```sh
npm ci
npm run build
npm run check
npm run check:package
dsh plugin --profile desktop add ./dist/dsh-taskflow-0.1.4.tgz
```

These commands require Node.js ≥24.9.0; `check:package` creates and validates `dist/dsh-taskflow-0.1.4.tgz`. `dsh` refers to the CLI provided by your current host; if your terminal cannot find it, use the host CLI's actual path. After installation, save your work and restart DSH. For the web app, replace `desktop` with `web`. Installing locally is not the same as publishing to npm and does not automatically update other profiles.

## Usage guide

Daily use starts in the main session: describe the goal and the model plans and executes persistent tasks; you watch progress in the right-hand checklist, adjust requirements through the conversation, and inspect how independent items are being executed through the child sessions on the left. There is no need to create each child session by hand or to write tool-call arguments yourself.

### 1. Open the plugin entry

Confirm that the plugin is installed and enabled for the current profile, and restart or reload as the host prompts after installing or updating. DSH needs a model that can converse and call tools normally, plus `spawn` child-session capability; business capabilities such as files, terminals, and browsers are provided by the host or the corresponding plugins.

Open the main session and click **checklist icon + Tasks** in the top-right corner to open the **To-do Checklist** on the right. If the task-progress plugin is installed, the entry sits to its right; in extremely narrow windows only the icon may be shown.

An empty checklist on first open is expected. The model creates concrete items only after you submit a goal that needs multiple steps; short questions and answers usually need no checklist.

### 2. Describe the goal in the main session

State the task, its scope, and the completion criteria directly. For example:

```text
Please build a knowledge-base document import feature for the current project.
Support Markdown and TXT, validate files, save the import results, and report failure reasons.
Plan persistent to-dos first, then execute them in dependency order; assign complex, independent modules to child sessions,
and let child sessions split further when needed. Provide the actual changes and verification results when done.
```

The model builds the task tree from the actual complexity instead of asking you to list every item first. The number of items, their depth, titles, and execution modes are determined by the work itself, not by a fixed template.

- **You want execution**: just describe the goal normally; when the information and tools are in place, the model should keep going after planning.
- **You only want a plan**: explicitly add "plan only this turn, do not execute yet" after the goal. You can start execution later through the conversation or the **Start** button.
- **A plan already exists**: keep making new requests in the same main session; the model maintains the existing checklist incrementally and does not rebuild it for a new turn.

The task plan is authoritative only once it is saved in the right-hand panel. Ordinary Markdown checklists in the chat and `todo_write` do not replace Taskflow's persistent ledger.

### 3. Check progress and start execution

Once a plan exists, the right-hand panel shows the plan title, stable task IDs, the parent-child hierarchy, statuses, and completion progress. When a plan already exists the panel tries to open automatically, and you can also open it at any time via the top-right entry.

![Task navigation and sessions](https://raw.githubusercontent.com/Oak-liuhj/dsh-taskflow/main/docs/screenshots/desktop.png)

| Action | Purpose |
| --- | --- |
| **Global plan / Current session** | View the complete task tree, or focus on the items owned by the current session. |
| **All items / Incomplete / Completed / Cancelled** | Filter by status; to preserve the hierarchy, ancestors of matching items may also be shown. |
| The collapse button next to an item | Collapse or expand its child to-dos. |
| Clicking an item title | Open the corresponding execution session, or focus that item in the responsible session. |
| The details menu on the right of an item | View requirements, completion criteria, parent item, execution notes, and the actual result. |
| **Start** | Submit that item's execution request to the main session and start it according to dependencies and ownership. |
| **Continue** | Request the resume of a paused, blocked, or failed item. |
| The activity menu at the right of the panel title | View historical changes such as additions, executions, modifications, and results. |

You can also send this in the main session:

```text
Execute the existing plan in dependency order, keep the original task IDs, and preserve completed results.
```

**Start / Continue** submits an execution request directly and shows feedback without overwriting any draft already in the input box. The model first reads the current state; if a delegated parent task is not running, it resumes the parent first. A successful submission means the request was accepted, not that the item is complete.

The completion progress at the top counts **non-cancelled root items**. When a child item completes but its parent still has remaining work, the top progress does not necessarily increase immediately.

### 4. Child sessions and multi-level collaboration

The plugin chooses an execution mode based on complexity and independence:

| Situation | Execution mode |
| --- | --- |
| A simple item, or one that must share the current context | Complete it in the parent session and create a read-only item child session that saves the actual process and results. |
| A complex item suitable for independent work | Delegate to a real child session. High-complexity independent items delegate automatically. |
| A complex part inside a child session that can be handled independently | Split it further and create grandchild sessions when depth allows. |
| The maximum delegation depth is reached | Execute in the responsible session and explain why in the details. |

The left-hand list keeps the prototype's bubble icon, expand arrow, status dot, 36px row height, 12px corner radius, and hierarchy connectors; in-progress items show a spinner. Click a child session to view its execution process, and the right-hand checklist can still switch to the global plan. Once session records are created, the left list syncs roughly every 1.2 seconds.

**When you only plan, only the right-hand checklist is produced; a child session is created for an item only when it actually executes.** Inline items create a record child session after `taskflow_start`; delegated items create their real execution session once they get an execution slot, so sessions for all to-dos are never created up front. Inline child items hang under their parent item's record; the actual work still happens in the responsible session, and records neither call the model again nor occupy a delegation slot. Records created early by older versions but never executed keep their data and are hidden from the plugin sidebar, reappearing after they truly start.

Before execution, the model decides whether to split each medium- or high-complexity item at every layer; if so it saves child items, and if not it saves the basis for direct execution. An existing main checklist does not skip the child-task judgment, and child tasks can split grandchildren in turn. Judgments are stored per task version and are refreshed when requirements change. Low-complexity actions can run directly, and the depth and concurrency limits still apply.

The left-hand session list collapses children by default. Clicking the main session or a child session opens that session; if it has children it also expands them, and clicking again while expanded collapses them. Sessions without children simply open. The arrow toggles the expanded state separately, and hierarchy connectors represent direct parent-child relationships. In a child session's task panel you can return to the parent via the breadcrumb path or "Back to parent session". Clicking an inline item opens its record child session; when you add requirements from a record panel, it returns to the responsible session with prefilling, and you still confirm and send.

**Execution order is not the same as parent-child structure.** "Survey, design, implement, integrate, verify end to end" are usually sibling phases under the main objective, ordered by prerequisites; only an item's constituent work hangs beneath it. Medium- or high-complexity design, entry-point development, or verification items with independent deliverables should be delegated first; sharing project files or reading earlier results does not mean the same session must be used. Brief operations, or items that must share the current conversation, can still run inline.

If you want independent execution, state it explicitly in the main session:

```text
Plan design, entry-point development, and end-to-end verification as sibling items under the main objective, executed in prerequisite order.
Give each its own child session, reading the artifacts saved by earlier tasks; split each task further by its actual complexity.
Keep the existing records of completed items; do not re-execute anything just to create sessions.
```

Historical inline items get a real record child session backfilled, showing their original requirements and saved execution results; the historical process stays in the original parent session, and backfilling never reruns the task or fabricates missing steps. New inline items persist their actual tool process continuously. A failed save shows the reason in the panel and retries automatically; restarts or retries never create the same record twice. Task IDs, execution versions, and completion results stay unchanged.

Defaults are `maxDepth: 2`, with the main session at depth 0, allowing two levels of child and grandchild delegation, and `maxConcurrent: 2`, allowing at most two delegation slots across the whole tree at once. When a parent task waits on its children it releases its slot so they can run.

Once a child session returns a valid completion result, the corresponding item is checked off automatically and the **direct parent session** is notified; the parent continues with its own remaining work, with no further verification or approval by the main session. A single child item completing does not mean the whole parent task is complete.

#### Model-suggested quick replies

Above the input box, **3–5 suggested replies** are generated from the session's latest conversation, task progress, and blocking reasons. Clicking one fills the input box; existing drafts and quotes are preserved, and you send it after confirming. Clicking a suggestion alone never executes a task.

Suggestions use the model selected for the current session and are an extra short request, allowed 4096 tokens (including model reasoning) and up to 60 seconds. The same context shares a cache, so polling never re-invokes the model, and suggestions refresh when the conversation or task state changes. They are not generated while an execution is running; failures show the cause — connection, model authentication/quota, timeout, or output format — with a retry entry, never retry in a loop, and never pass off canned text as model suggestions. If you see a notice that the backend did not load right after installing, restart DSH; if there is no conversation yet or no model is selected, converse normally first. Disable the feature with `quickReplies: false`.

### 5. Add, modify, and cancel items in the conversation

In the main session, say which item you want to adjust. The IDs below are examples; replace them with the actual IDs in your checklist. When making several adjustments, describe the target and requirements separately for each.

| What you need | Example conversation |
| --- | --- |
| Add under the current item | `Add a mobile check under the current task.` |
| Add under a specific item | `Add a verification item "keep original data when import fails" under T-003.` |
| Change task requirements | `Change T-003's requirements: add duplicate-file detection and make the error messages explicit.` |
| Adjust execution order | `Move T-005 ahead of its sibling items, keeping the original ID.` |
| Cancel tasks | `Cancel T-006 and its children, keep the history, and do not change other items.` |

New items attach by default under the currently executing or selected item; from the main session you can name the parent task explicitly by task ID or unique full name. If no current item can be determined, the item is added to the root plan; duplicate names or an unfindable target require clarification. A child session can maintain only its own subtree; make cross-item adjustments in the main session.

![Task details and actions](https://raw.githubusercontent.com/Oak-liuhj/dsh-taskflow/main/docs/screenshots/task-detail.png)

You can also use the interface:

- **Add under current task / Add under main task** at the bottom of the panel, or **Add child item** in the details: prefill the input box, add the content, and send.
- **Edit requirements**: prefill the input box, write the new requirements, and send.
- **Cancel task**: cancels that item and its children immediately, keeps the records, and never counts cancellation as completion.
- **Move up / Move down**: reorders siblings directly, keeping task IDs and execution history; dependency constraints still apply.

Changing requirements increments the version, so an old execution result cannot satisfy the new requirements; affected unfinished children are paused and later continue under the new requirements. Adding a child to a completed item reopens that item and its completed ancestors, and historical reports are preserved.

### 6. Using the tool view, resizing, and floating

The tool area is closed by default. When the model actually invokes a browser, file, command, or other plugin tool, the current address or output can be shown **to the left of the session that invoked it**; plain text replies never trigger it. Tool display requires that session to already be associated with a Taskflow plan.

For example, ask in the responsible session:

```text
Read the files already modified in the current module, show the actual results in the tool view, and continue with the remaining work.
```

Or, when the host has browser capability:

```text
Use the browser to open the project's local page, check the import interaction, and show the actual page address.
```

When a tool is invoked by a child session, switch to that child session to view it. The view is saved per session, so tools from all child sessions are never pooled into the main session.

![Tool view at the left of the session](https://raw.githubusercontent.com/Oak-liuhj/dsh-taskflow/main/docs/screenshots/desktop-tool.png)

| Action | Effect |
| --- | --- |
| Drag the tool area's right edge | Resize the tool area horizontally; once the separator has focus, the left and right arrow keys also work. |
| Click **Float tool view** | Float the tool window over the DSH interface, freeing space for the conversation. |
| Drag the floating title bar | Move the tool window. |
| Drag the floating window's bottom-right corner | Resize the floating window. |
| Click **Dock tool view** | Return it to the left of the conversation. |
| Click **Collapse tool view** | Close the current view; later tool invocations can expand it again. |
| On narrow screens click **Conversation / Tools** | Switch the displayed area. |

Layout preferences are saved per session in the current browser. The tool view detects the actual file paths returned by successful calls and displays them according to format:

| Artifact or operation | How it is shown |
| --- | --- |
| Markdown (`.md` / `.markdown`) | Automatically uses the host Markdown plugin as a preview inside the tool view, with no selection step. |
| Excel (`.xls` / `.xlsx` / `.csv` / `.tsv`) | Automatically uses the host document preview plugin to show the table inside the tool view. |
| Word, PPT (`.doc` / `.docx` / `.ppt` / `.pptx`) | Previews inside the tool view with the host's corresponding document plugin; the rendering service is provided by the host. |
| PDF | Previews inside the tool view with the host's PDF plugin. |
| Browser operations | Shows the address actually returned and automatically asks the host's browser plugin to open it. |
| Multiple files | Shows plugin previews one by one inside the tool view with no file selection; scroll to view the other artifacts. |

Automatic opening applies only to the task session you are viewing; background child sessions never take over the current page, and you can view their artifacts after switching to them. Polling never opens anything twice, and consecutive browser operations on the same address never keep creating pages. When the preview or browser plugin is missing, the specific reason is shown; after enabling it, click the corresponding open button to retry.

Document previews follow resizing, floating, dragging, and scrolling of the tool area; closing the tool area or switching sessions releases only this preview and never closes documents you opened yourself. Clicking the top-right **icon + Tasks** expands the checklist and clicking again collapses it; if another right-hand page is being displayed, it switches to the task checklist.

A child task's execution process and key findings stay in that child task's session. The model saves phase progress through `taskflow_progress`: delegated items write directly to their execution session, and inline items write to their corresponding record child session. The actual tool process is saved automatically, and late results are recorded under the original tool call. The final result is saved to the child task first, and then the completion notice tells the direct parent task; intermediate steps are never reported to the parent one by one.

**0.1.4** expands these records by default, showing the step goal, actual operations, key findings or verification results, next step, and blocking reason. Inline records automatically distinguish model calls, public model output, tool-call arguments, and returned results; when the raw record provides the model, tool, duration, or failure status, those are shown too. Content supports Markdown, tables, and code, and can be collapsed manually. Older "context injection · taskflow · T-xxx execution process" records can be read directly with no need to rerun tasks, and missing history is never invented.

File paths come from explicit path fields returned by tools, never guessed from commands or ordinary replies. If a document is generated by a terminal script, ask the model to then call `taskflow_open_view` with `kind: "editor"` and the real `filePath` (use `files` for multiple files); do not just write the path in the reply. Document reading, permission checks, rendering, and loading errors are the host preview plugin's responsibility; Taskflow no longer reads files directly. Enable the host document preview plugin; when it is missing the reason is shown, and you can click "Retry opening" after enabling it.

Browser automation, the terminal, and editing are still performed by the original tools or their plugins. The host browser opens the same address, but a third-party automation plugin's browser may not share its login session, page progress, or tabs, and opening the view does not mean the operation is complete. Detected documents are always handed to the host preview, while other tools can show dedicated views registered by their plugins.

Other client plugins can register dedicated renderers via `taskflowViews.register(kind, Component)`; see the [architecture notes](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/docs/architecture.md).

In both the right-hand checklist and the left-hand child sessions, items actually in `running` show **In progress** and a spinner; once complete they stop spinning and are checked off. Queued, awaiting-children, blocked, and paused items each show their own status, and never turn into running just because you clicked the session. Statuses sync roughly every 1.2 seconds, and when the system enables reduced motion a static progress icon is kept.

The tool view keeps only a compact title bar, hiding file paths, duplicate open actions, and success hints, and document previews fill the remaining height; multiple documents scroll vertically. Loading failures can still be retried. In normal docked mode the right-hand checklist defaults to 300px, and its left edge can be dragged to change the width, which is remembered automatically; when the window narrows it adapts by shrinking, and restores your preference afterward. Fullscreen, floating, and other plugin pages keep using the host layout. While suggestions wait for the current main task to finish or are generating, a small spinner and "Suggesting..." are shown, aligned with the left edge of the suggestions; no extra concurrent model call is made while waiting, and it stops on completion or failure.

### 7. Handling blocked, failed, and resumed tasks

Task status reflects the actual current execution:

| Status | Meaning and action |
| --- | --- |
| **Pending** | Not started yet; let the model continue planning, or click Start. |
| **Queued** | Waiting for scheduling or a concurrency slot; no need to resubmit. |
| **Running** | The responsible session is working on the item. |
| **Awaiting children** | The parent task is waiting for child results and will continue its own work afterward. |
| **Paused** | Interrupted, for example by a host restart or a requirement change; explicit continuation is required. |
| **Blocked** | Missing files, access methods, permissions, or a required confirmation; supply the missing conditions first. |
| **Failed** | This execution errored; review the cause, resolve it, then continue. |
| **Completed** | A valid completion result has been saved and usually needs no re-execution. |
| **Cancelled** | The item and its children were stopped; history is preserved. |

Blocked or failure reasons appear directly under the item, and the full result is available in the details. Queued and awaiting-children are normal stages and should not be treated as faults.

To resolve a blockage, first add the information in the main session and specify the task ID, for example:

```text
The sample file T-003 needs is now at fixtures/sample.json in the project; continue the validation under the original task,
keep completed children and existing results, and do not recreate the checklist.
```

The paths you provide should actually exist. If the item has not resumed yet, click **Continue**, or send `Continue T-003.` to see the submission feedback and subsequent tool calls. If external conditions are still unmet the item may become blocked again; clicking continue never completes it automatically.

If a delegated parent task has ended, resuming creates a new responsible session; the left side keeps the historical execution sessions and their parent-child relationships. An atomic item's completion record is never cleared by a retry.

### 8. Continuing across turns, refreshes, and restarts

The task checklist is stored in a dedicated ledger. Subsequent conversation, page refreshes, and switching sessions never clear the original plan. When you want to check progress, send this in the original main session:

```text
Report the current plan's progress, blocking reasons, and next steps; do not rebuild the tasks and do not re-execute completed items.
```

After restarting DSH, reopen the **original main session** to see the existing tasks, stable IDs, hierarchy, completion records, and history. Items that were running at restart time become **Paused** and need explicit continuation; they are never rerun automatically.

Keep making follow-up adjustments to the same goal in the original main session; completely independent new goals can use a new main session. A new main session does not automatically inherit another main session's plan. Full migration also requires the native DSH session data; copying only the task ledger is not enough.

### Common questions

| Symptom | Check and fix |
| --- | --- |
| The "Tasks" entry does not appear | Check that the installed and enabled version is for the current profile and restart to load it; in extremely narrow windows only the icon may be shown. |
| The answer contains a checklist but the right side is empty | Check whether the persistent plan was saved. In the main session, ask to "save the items just now as a persistent plan via taskflow_plan"; plain text and `todo_write` never reach the ledger. Short questions may legitimately skip planning. |
| Automatic planning says retries have stopped | Check the tool errors and add the missing information, then request planning again in a new turn with corrected arguments; the model gets at most two backfill reminders and at most four planning steps, and never retries forever. |
| There are to-dos but no child sessions | Inline items create their records automatically after the plan is saved, pending host persistence and a sidebar refresh; when the delegated parent session has not been created yet, wait for the parent first. Failures show as "Child-session record pending sync". Independent delegation still requires starting and meeting the dependency, depth, concurrency, and host-provider limits. |
| Grandchild sessions do not appear | Confirm the child item was actually delegated and started; delegation is limited to two levels by default, and to-do hierarchy is not session depth. |
| Clicking continue does not switch to running immediately | Check the submission feedback and the main session state first. The request must be processed by the model and may be queued for a later turn while it is busy; supply missing conditions following the error message. The old button behavior requires updating to the fixed version and restarting. |
| The tool area does not open | Confirm you are viewing the session that actually invoked the tool and that the session is associated with a Taskflow plan; plain text replies never trigger the tool area. |
| The panel reports HTTP 404 / 405 | Check that frontend and backend both use the same fixed version and the current profile, then restart and retry; if it persists, record the exact API path, host version, and redacted logs. |
| Tasks become paused after a restart | This is interruption recovery. Confirm the previous results and remaining work, then click continue; there is no need to delete and recreate the plan. |

## ⚙️ Settings

Adjust these in the plugin configuration of the profile you use; see [cordis.patch.yml](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/cordis.patch.yml) for the defaults.

| Option | Default | Description |
| --- | --- | --- |
| `autoPlan` | `true` | Checks the model's complexity judgment and whether the plan was recorded; when disabled, a plan is created only on explicit request. |
| `quickReplies` | `true` | Shows 3–5 model-generated suggestions above the input box; an extra short request using the current model, cached per context. |
| `maxDepth` | `2` | Maximum delegation depth with the root session at 0; can be set from 0 to 8. |
| `maxConcurrent` | `2` | Delegation slots executing at once across the whole tree; a parent task releases its slot while waiting for children; can be set from 1 to 16. |
| `maxTasks` | `200` | Upper limit of items per plan; can be set from 1 to 2000. |
| `provider` | `spawn` | A child-session provider already registered with the host. |
| `dataDir` | `${DSH_HOME}/taskflow` | Task ledger directory; `~/.dsh/taskflow` when the environment variable is unset. |

## Notes

- **Compatibility** — the current version is **0.1.4** and requires Node.js **≥24.9.0**; the DSH compatibility declaration is `>=0.2.1-rc.3 <1.0.0-0 || >=0.2.2-0 <1.0.0-0 || >=0.2.3-0 <1.0.0-0 || >=0.3.0-0 <1.0.0-0`. The host must enable `tools`, `agents`, `sessions`, `systemPrompt`, `subagents`, and the corresponding client services.
- **Planning and execution** — automatic planning is guided by model prompts, and the actual decomposition and tool choices depend on the host model. The task ledger is independent of `todo_write`, and later turns maintain the original plan through incremental operations.
- **Data and recovery** — only one active writer is allowed per `dataDir`. Back up the entire directory after stopping the host; full migration also requires backing up the native DSH sessions. Tasks still executing at interruption time become paused and resume from the responsible session; uninstalling the plugin keeps the ledger data.
- **Verification scope** — 0.1.4 passes 71 automated tests, 12 version-boundary checks, and fixed-response-model integration tests against `0.2.1-rc.3`, `0.2.2-rc.2`, and `0.2.2-rc.3`; execution records were additionally regressed with the native SlotCore and the actually bundled client under jsdom on those three versions, covering cold reads and repeated start/stop. Suggestion requests were previously validated against real models; the full native interface, the quality of real-model task decomposition, and third-party tools still require acceptance. See the [acceptance record](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/docs/acceptance.md) for details.
- **Language** — the plugin documentation is available in Simplified Chinese and English; the task navigation interface is currently displayed in English.

## Like it?

Star the project on [GitHub](https://github.com/Oak-liuhj/dsh-taskflow), or file an [issue](https://github.com/Oak-liuhj/dsh-taskflow/issues) / PR. When reporting, please include the plugin and DSH versions, profile type, reproduction steps, and redacted logs.

For development and contributions see the [development notes](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/docs/DEVELOPMENT.md) and the [publishing notes](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/docs/PUBLISHING.md).

## License

Original code is licensed under [Apache-2.0](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/LICENSE); the reused DeepSeek interface styles and icons remain under the MIT license, as described in [NOTICE](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/NOTICE) and [DeepSeek-MIT.txt](https://github.com/Oak-liuhj/dsh-taskflow/blob/main/licenses/DeepSeek-MIT.txt). Fonts embedded in the repository PRD are distributed under OFL-1.1, and neither the fonts nor the full PRD are included in the npm runtime package. This is a community plugin.
