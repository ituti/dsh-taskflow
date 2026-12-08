# Architecture and tool protocol

## Components

```mermaid
flowchart LR
  Main[Main session model] --> Tools[taskflow tools]
  Tools --> Service[TaskService authoritative task tree]
  Service --> Store[FileStore atomic file ledger]
  Service --> Scheduler[TaskRuntime queue and concurrency]
  Scheduler --> Spawn[DSH subagents.startActivation]
  Spawn --> Child[Real child session]
  Child --> Tools
  Child --> Result[Final structured result]
  Result --> Service
  Service --> Outbox[Persistent completion notification]
  Outbox --> DirectParent[Direct parent session steer]
  Service --> RPC[Owner RPC]
  RPC --> UI[Hierarchy checklist and left tool view]
```

`src/domain` owns state and ownership rules; `src/application` owns whole-tree scheduling; `src/storage` owns the ledger and transactions; none of these layers depend on DSH. `src/server` adapts rc.2 tools, configuration, system prompts, agent events, completion notifications, and owner RPC in separate modules. `src/client` renders navigation using session slots and presents the left tool area through an isolated portal. `scripts/dev` is a standalone acceptance environment, not a production entry point.

## Data and ownership

`taskflow.json` stores the schema, global revision number, plans, session-to-plan mapping, and the notification outbox. A plan contains a stable UUID, the root session ID, the task dictionary, each session's current task, the tool view, and the event log. Tasks use sequential `T-001` IDs; changing a title or reordering siblings does not change the ID.

Task parent-child relationships and dependency relationships are modeled separately. The responsible session is the execution session of the direct parent task; when the parent task has not yet been delegated, it falls back upward to the actual responsible session. Inline tasks reuse the responsible session; delegated tasks use a separate native child session, with the binding persisted before startup. A child session may only modify the subtree it is responsible for; the main session may operate on the whole tree.

The task version describes the current requirements, and the attempt UUID describes one execution. A submitted result must match both, as well as the executing session. Updating requirements aborts the old execution and increments the version; the original report and attempt number are retained for history. Adding children after completion reopens the completed ancestors. Cancellation retains the record and session and does not satisfy the dependency's "completed" condition.

## State

```mermaid
stateDiagram-v2
  pending --> queued: delegation start
  pending --> running: inline start
  queued --> running: concurrency slot and child session assigned
  running --> awaiting_children: awaiting children, releases slot
  awaiting_children --> running: child reports, this level resumes
  running --> completed: valid result and children finished
  running --> failed: runtime error
  running --> blocked: missing input
  running --> paused: requirement change or host interruption
  queued --> paused: host interruption
  completed --> pending: child added
  pending --> cancelled: user cancellation
```

The diagram lists only the main transitions; all non-cancelled states can be updated or cancelled subject to constraints. A parent task must complete its own remaining work before submitting its result; awaiting children does not constitute an extra review. The wait interface returns unstarted inline items so the model can continue working, avoiding deadlock from waiting on its own work. The depth limit is evaluated synchronously at start time; the task is converted to inline execution and the model is informed in the tool return value.

## Model tools

| Tool | Parameters and purpose |
| --- | --- |
| `taskflow_plan` | `title, goal, tasks`; creates the plan once only, does not overwrite an existing plan |
| `taskflow_status` | Reads the full plan, current task, versions, and tool view |
| `taskflow_add` | `tasks, parentId?, expectedVersion?`; adds to the current or specified task |
| `taskflow_update` | `taskId, version, patch`; incrementally modifies requirements, mode, ownership, dependencies |
| `taskflow_cancel` | `taskId, version`; cancels the entire subtree |
| `taskflow_reorder` | `taskId, direction, expectedVersion`; move sibling up -1 / down 1 |
| `taskflow_start` | `taskId`; returns actual execution information such as version, mode, attempt |
| `taskflow_wait` | `taskId`; releases the current level's delegation slot and waits for child execution to finish |
| `taskflow_complete` | Inline task submits `taskId, version, attemptId, status?, summary` |
| `taskflow_open_view` | `kind, title?, url?, content?, filePath?, files?`; displays the actual page or document |

Task input supports `title / instructions / criteria / complexity / independent / mode / parentId / dependsOn`. The same-batch `ref` can be used for parent and dependency references, including forward references. `complexity` is low / medium / high; when no mode is specified, medium/high-complexity independent tasks are delegated and all others run inline. `patch` can modify title, instructions, criteria, complexity, independent, mode, parentId, and dependsOn; changing the execution mode requires mode to be provided explicitly.

Delegated tasks must ultimately submit through DSH's native structured output:

```json
{ "status": "completed", "summary": "actual result and traceable evidence" }
```

`blocked / failed` may also be returned, which does not tick the task as completed. Without a valid structured result, when the host stop reason is abnormal, or when children have not finished, the task is not falsely reported as completed.

## Persistence and notifications

All modifications run as serialized transactions; in-memory state is published only after the temporary file write, fsync, and rename succeed. A single-writer process lock prevents two hosts from overwriting each other. Corrupted state refuses startup and preserves the original file instead of overwriting it with empty state. Restart preserves completed items, pauses interrupted tasks, and does not automatically rerun them.

The completion state and the outbox are committed in the same transaction. Notifications are deduplicated by the combination of plan, task, version, and attempt; the deterministic message ID in the agent inbox and session history deduplicates again, and the session is flushed after delivery. If the parent session is offline or persistence fails, redelivery is retained; pending notifications for old versions are invalidated. This implementation does not promise exactly-once execution of business operations in external browsers or terminal commands; confirm against the actual environment before retrying.

`taskflow_progress` writes the actual stage progress provided by the model into the current task's recording/delegation child session, verifying current execution ownership and requirement version, and does not create parent-level progress notifications. Inline tool results are bound to the task from the time of the call by toolCallId, preventing late results from writing into the wrong task after switching items. Before the final completion notification is sent, the child session result is persisted first; if recording fails, the outbox is retained for retry. When the direct parent is an inline record, that parent record only appends the final completion summary, and the executing agent continues to work along the original notification chain.

## Client and extensions

Owner-only `/api` RPC: `taskflow/view`, `taskflow/action`. The UI syncs every 1.2 seconds and does not use browser local cache as authoritative data. Session switching prevents stale requests from polluting the new view, and a single poll does not overlap with itself. All UI text is rendered as React text; HTML is never interpreted.

Native `sidebar.right.pane.tab` slots are mounted by registration-defined ID; the header entry uses `conversation.session.header.utilities`. Add, update, and continue prefill and focus through this session's input facade, and are handed to the model once the user sends them; cancel and reorder are submitted directly as user interface operations.

The left tool DOM compatibility layer is limited to rc.2's `[data-conversation-content]`, `data-conversation-session`, and `data-content-phase`, inserting only its own nodes and class names without moving host content. It cleans up on session switch and unmount. When the target node is absent, it observes the DOM until it appears, and does not crowd the layout during the Hero phase.

Optionally register a dedicated tool renderer:

```jsx
const dispose = ctx.taskflowViews.register('browser', ({ tool, sessionId }) => (
  <YourBrowserController taskId={tool.taskId} sessionId={sessionId} url={tool.url} />
));
```

Browser control, permissions, and interaction for the renderer are the responsibility of the corresponding plugin. Non-document dedicated tool views can be registered for `browser/editor/terminal/plugin`. Once a document is recognized, `sidebarRight.openResource(address,{revealIfOpened:false})` creates a dedicated resource tab and, through `float(tabId)`, preserves the full scope of the host preview while restoring the original panel focus and expanded state. rc.2/rc.3 do not provide a document preview Factory, so this uses the native `data-sidebar-right-tab` and `data-dockkit-float` markers of its own preview tab and adapts only that overlay's viewport position, size, stacking level, and clipping so that it renders inside the tool panel; it does not re-parent the DOM, does not replace the plugin renderer, and does not reuse user tabs. When the target moves, resizes, or scrolls, the adaptation updates in sync; on session switch or unmount it releases only its own resources through `closeIn(sessionId,tabId)`. This layout adaptation depends on the current host DOM and must be revalidated in UI acceptance after upgrades; host formatting and permissions remain the responsibility of the preview plugin. For web pages, use `sidebarRight.openTab('browser', {params:{url}})`.

Task entry switches based on the task panel's actual visibility state from useTabInfo and the public sidebar API; when the checklist is visible it collapses, and when the checklist is hidden or another page is being shown it opens the checklist. An embedded document gaining overlay focus does not change the actual visibility determination of the checklist.

`tools/execute` reads the SDK's `exec.arguments` and shows the execution state; `tools/result` reads only the real result that was ultimately accepted and identifies documents from explicit path fields. The view ID prevents old results from overwriting new operations, and a closed view is not reopened by a late result. Failed results do not trigger automatic opening of a document or browser. For documents generated by the terminal without a returned path, the model specifies them explicitly by calling `taskflow_open_view`.

Neither Markdown nor Office/PDF is read or decoded inside Taskflow; read authorization, format rendering, and loading errors follow the host document preview plugin. The opener is created in the sub-scope where `sidebarRightTabs/sidebarRight/uiWorkspace` are declared and injected, and uses only services from that scope; it does not access `remote.workspaceFiles` or `documentPreviews`. When a resource declaration is missing, it shows that the plugin is not ready along with a retry button. Automatic opening occurs only in the foreground session and is deduplicated by tool/session/path; asynchronous feedback is discarded after the target changes or on unmount. State sharing between page opening and third-party automated browsers is not guaranteed; dedicated live-control views are integrated through extension registration. Browser addresses still accept only credential-free HTTP(S).

The task checklist and the sidebar tree share real task state, and only running shows a spinning icon and "running"; awaiting and blocked are not conflated. Execution state is updated by the start, delegation, wait, and completion transactions; UI clicks do not fake execution state.

### Prototype style sources

The left tree's session-row/session-children, status dots, and the suggestions rules for quick replies above the input box are also generated from the prototype and isolated to Taskflow's own nodes; the main session only adds style classes and its own icon/status nodes, does not move away the native title and action menu, and restores the original controls on unmount.

Record and execution ownership are separated: the record's parentSession is the direct parent item's recording/delegation session, while executionSessionId still denotes the agent that actually executes. The record is created on first use only when attempts>0, and sessions are not pre-created by planning or adding; legacy unexecuted records are retained but not projected to the sidebar. Creating a record does not start an agent. When a delegated parent has no actual session yet, children are not laid out flat but are created once the actual start occurs. Completion records retain the original attempt's parent address and are not regenerated when the parent retries.

PlanningCheck checks both the initial planning round and the medium/high-complexity item currently being executed. An existing plan no longer bypasses the child-item check; at this point taskflow_assess's needsPlan indicates whether children are needed, persistently storing decomposition.version/needsSplit/reason. Once decomposition is judged necessary, business tools are released only after the decomposition is actually recorded via taskflow_add; when existing children are executed item by item, the check recurses. A same-version judgment that explicitly requires no decomposition remains valid after reload; a judgment that was not recorded ends with at most two closing reminders and stops after four steps, avoiding infinite retries. Only the model has judgment authority; fixed subtasks are not generated by keywords.

Quick replies use the official conversation.input.dock slot, located above the input card, and are read through the quick-replies of the authenticated taskflow/action. The server calls the current model's llm.stream (purpose=taskflow.quick-replies), passing only a limited amount of recent text and the task summary, without providing tools, entering the agent inbox, or changing tasks. 4096 tokens are reserved for reasoning and visible output, with a 60-second timeout; max-tokens, authentication, quota, format, and session-read errors are handled separately, and raw model exceptions are not returned to the client. Deduplication is by context fingerprint, and old generations are cancelled while busy; on failure the result is cached until the context changes or the user retries manually, and requests are cancelled on unmount. Cold sessions restore routing by reading native request/header.header.config or model/selection. Clicks are appended through the draftRev conflict-safe append of inputActions.insertText, preserving references and existing drafts.

`scripts/prd-assets.mjs` runs during `npm run build` and when the dev server starts. The script reads the PRD retained in the repository and generates component-scoped CSS, SVG paths, and the Fish logo into `src/client/generated`. The full host injects only these component styles, not the prototype's global app/sidebar/composer rules. `styles.css` handles host isolation, the tool portal, and breakpoint adaptation.

The acceptance shell additionally loads the PRD's full layout styles via `/prototype.css`; `/prototype` serves the original PRD. The shell switches by area tabs on narrow screens without altering the host's existing sidebar. Task details use a native modal dialog on document.body, dismissible via Escape, the close button, or clicking outside the backdrop, avoiding overlaying details inside the right-side task tree.
