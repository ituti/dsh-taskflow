# Intelligent Task Orchestration

An intelligent task orchestration plugin (0.1.3) for DeepSeek Harness, providing persistent hierarchical task plans, on-demand child sessions, and completion notifications.

## Requirements

Node.js ≥24.9.0. The host must enable tools, agents, sessions, systemPrompt, and subagents, and register a `spawn` child-session provider; the client requires the session, workspace, and right-sidebar services. Host compatibility declaration: `>=0.2.1-rc.3 <1.0.0-0 || >=0.2.2-0 <1.0.0-0 || >=0.2.3-0 <1.0.0-0 || >=0.3.0-0 <1.0.0-0`. The declared range and the versions actually tested are recorded separately; see the repository's acceptance record for details.

## Usage

Describe the goal in the main session, and the model creates a task plan based on complexity, independent of `todo_write`. Simple items are completed within their owner session; complex and independent items can create a child session, and can continue generating grandchild sessions within the configured limit. A valid result immediately completes the item and notifies the direct parent session, with no parent approval step.

Subsequent messages make only incremental changes and do not overwrite the original plan. Newly added items are attached to the current task by default; the main session can explicitly specify a parent task ID or a unique full name. After the requirements are modified, the version increments and old execution results are invalidated. Adding children to a completed task reopens its ancestors and retains the historical report.

The right side displays the hierarchical checklist directly. Adding and editing prefill the session, and the model executes them after sending; the Start/Continue button submits an execution request directly to the main session and shows the result, preserving the user's draft. The model restores the original parent-child tasks, and completed children are not executed again; blocked reasons are shown directly, and items still remain blocked when external input is missing. Cancellation and sibling reordering can be operated directly. Below the main session on the left, real multi-level child sessions and retry history are displayed, opened by their actual direct parent-child addresses.

Example:

```text
First plan the knowledge base import task, delegating the complex parts as needed.
Add a mobile check under T-005.
Modify the requirements for T-003 to add PDF support.
Continue executing T-003.
```

## Data and Tools

The left session list uses the prototype's bubble/expand icons, state dots, and hierarchy guides. Planning alone creates no child sessions; inline items create a real record once they start executing, and delegated items create an execution session once they are granted an execution slot. Nested inline sub-items are attached under the record of their corresponding parent item, and unexecuted items are not generated in advance. Old records that were created in advance but never executed keep their data and are hidden. At each level, every medium/high-complexity item has the model decide before execution whether to keep breaking it down; the decision is saved per task version, and sub-items can likewise break down further into grandchild items.

Above the input box, 3–5 quick replies are generated from the latest conversation, task state, and blocking conditions. This uses an extra request to the current session's model, reserves 4096 tokens (including reasoning), and waits up to 60 seconds; the same context is cached, execution waits while busy, and failures show the specific category with a retry option. Clicking appends the content to the draft, preserving existing text and references, and it is sent only after you confirm; set quickReplies=false to disable it.

The ledger is located at `${DSH_HOME}/taskflow` by default, or `~/.dsh/taskflow` when the environment variable is not set. Only one active writer is allowed per directory. Back up the entire directory after stopping the host; a complete migration also requires backing up native DSH sessions. Interrupted tasks are restored as paused and must be continued from their owner session.

Browser, command, and edit operations are still executed by host tools. Markdown, Excel, Word, PPT, and PDF automatically use the host's document preview plugin, integrated into the tool view panel; multiple files are previewed one by one, with no need to choose a file or a preview mode. The preview resizes with the tool area, floats, drags, and scrolls, and closing it only cleans up the previews from that session. Taskflow does not read documents directly; read permission, rendering, and loading errors are the responsibility of the host preview plugin. HTTP(S) addresses returned by browser tools are passed to the host browser plugin; shared login state or page progress with third-party automation browsers is not guaranteed. File recognition comes from explicit paths in successful tool results; when the terminal does not return a path, pass the actual filePath to taskflow_open_view. When a plugin is missing, the reason is shown, and once it is enabled you can click "Retry open".

The icon in the top-right corner plus "Tasks" supports expanding on click and collapsing on a second click. Execution progress and key results are kept in the current subtask session, and the model uses taskflow_progress to save stage progress; inline items write to the record child session, and delegated items write to the execution child session. The final result is notified to the direct parent task only after it has been saved successfully; process notifications are not sent one by one.

The tool area can be widened by dragging or adjusted with the keyboard, and supports floating, dragging the title bar, resizing the floating panel, and re-docking, with the layout saved per session. Items on the right and child sessions on the left show "In progress" and a spinning icon during real execution, and stop spinning when waiting, blocked, paused, or completed; state syncs about every 1.2 seconds. Other plugins can register dedicated renderers.

The tool view keeps only a compact title bar, hides file paths, duplicate-open controls, and success notices, and the document preview fills the remaining height; multiple documents scroll vertically. Loading failures can still be retried. The right-side To-do Checklist defaults to 300px in normal docked mode, and you can drag its left edge to resize it, with the width remembered automatically; when the window narrows, it adapts by narrowing, and restores your preference afterwards. Fullscreen, floating, and other plugin pages continue to use the host layout. While waiting for the current main task to finish or while it is generating, suggested replies show a small spinner and "Generating suggestions..." aligned with the left edge of the suggestion content; no additional concurrent model calls are made during the wait, and it stops after completion or failure.

## Validation Scope

Domain rules, the client, and the real DSH AgentLoop integration have been validated with a fixed-response model. The screenshots come from an explicitly labelled local acceptance shell; full profile installation, real-model planning, and third-party tools still require acceptance. Compatibility should be rechecked before upgrading the host.

Original code is Apache-2.0, and the reused UI portions are MIT; see NOTICE and licenses/ for complete attribution.
