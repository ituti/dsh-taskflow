# Development notes

## Directory layout and dependency direction

```text
index.js                      # stable server entry point
client.js                     # ModuleLoader build artifact committed to the repository
src/
  domain/task-service.mjs     # task tree, ownership, versions, state, and transaction rules
  application/task-runtime.mjs# whole-tree scheduling, waiting, concurrency, and notification redelivery
  storage/task-store.mjs      # atomic file ledger, single-writer lock, and in-memory storage
  server/
    index.mjs                # host lifecycle assembly
    config.mjs               # config schema
    prompts.mjs              # model planning conventions
    tools.mjs                # mapping from model tools to domain operations
    session-context.mjs      # state injection and delegation constraints
    notifications.mjs        # direct parent notifications and session persistence
    tool-views.mjs           # display adaptation for actual tool calls
    rpc.mjs                  # owner UI operations
  client/
    index.jsx                # slot registration and left-side portal compatibility layer
    components/              # TaskPanel / TaskDialog / ToolPanel
    hooks/                   # session state polling
    model.mjs                # display tree and progress projection
    styles.css               # host isolation and layout adaptation
    generated/               # styles and SVG synced from the PRD, do not edit by hand
scripts/                     # build, validation, and isolated acceptance shell
locale/                      # user-visible bilingual metadata
marketplace/                 # listing YAML and submission drafts
licenses/                    # third-party licenses
```

`domain` depends only on Node; `application` depends on the domain services and injected host interfaces; `storage` does not depend on DSH; `server` handles all DSH API adaptation. The client does not read the file ledger directly, but syncs through owner RPC. The root entry point and task data schema keep their original values, and this file move does not migrate or rewrite existing data.

## Common commands

```sh
npm ci
npm run build          # sync PRD styles/icons and compile the client
npm run build:check    # only compare generated artifacts, write no files
npm test               # domain, scheduling, client, and real AgentLoop fixed-model tests
npm run check:release  # metadata, entry point, dependencies, licenses, and submission format
npm run check          # the consistency checks above + tests + release checks
npm run check:package  # pack and really install the tgz, check production entry and client
npm run check:hosts    # install the final package and each exact host version in an isolated directory, run fixed-model integration
npm run dev            # http://127.0.0.1:4173
```

Source development requires devDependencies to be installed; the published package is a prebuilt runtime artifact and does not contain source development tools, JSX, the full prototype, screenshots, or tests. Do not add install-time build or fetch scripts that depend on a development environment.

## Styles and acceptance

Keep `docs/prototype/dsh-taskflow-prd.html` as the authoritative prototype. `scripts/prd-assets.mjs` extracts only the task tree, tool window, and dialog rules, adds component scoping, and generates CSS and SVG components. After updating the prototype or the generation logic, run the build, then check desktop, mobile, and light/dark themes; the full MIT notice is retained in the generated client.

The dev shell uses the real DSH AgentLoop, JSONL session persistence, and a fixed-response model, with data in `.local/dev`. It does not read user keys and does not execute real business operations; `/prototype` lets you compare directly against the prototype. For the specific evidence boundaries of automation and screenshots, see [acceptance notes](./acceptance.md).

## Dependency policy

`@deepseek-ai/dsh-tools`, `dsh-llm`, and `schemastery`, which the server imports directly, are declared as required peers so that the installer can resolve the actual imports. The Cordis context is injected by the host; React / ReactDOM are provided by the browser ModuleLoader and declared as optional peers, while still installed at exact versions during development. No esbuild, test fixtures, or full DSH executable are introduced into the production runtime.

`engines.dsh` uses the same range as the server-side DSH peer, starting from 0.2.1-rc.3 and excluding 1.0.0 and its prereleases; development dependencies are pinned to rc.2 as a reproducible test baseline. Release validation checks version boundaries, README, and peer consistency; real host test results are recorded separately and cannot be inferred from range validation. Changes to the registry's `latest` or `next` tags do not automatically widen the compatibility declaration. Node CI uses 24.22.1, matching the locally verified version; the minimum declared version is 24.9.0.

## Commits and CI

CI runs build consistency, tests, release format, and real package installation checks on Linux and Windows; it only uploads the candidate tgz and checksum, and does not publish to npm or open a marketplace PR. Commits include new source, generated artifacts, lockfile, and docs; do not commit only half of a file move, and do not commit `.local`, credentials, ledgers, or dist.

## Building in restricted workspaces

The build defaults to building from the current project. If a native esbuild cannot read a directory ancestor of the working copy, you can set `TASKFLOW_BUILD_SOURCE` to point at a client source directory that has been compared file by file and found identical in content; this only affects where the source is read during the build and client tests, and artifacts are still written into the current project. This option is for isolated verification, is not included in the runtime package, and does not change the default build behavior.

`check:hosts` tests 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3 by default; versions can be specified via the comma-separated `TASKFLOW_HOST_VERSIONS`. Run `check:package` first, then the host matrix; results are recorded in `dist/host-report.json`, bound to the SHA-256 of the actual tgz. The report only proves the server-side fixed-model flow, not that the full native UI and production models have been accepted. The tests install real host dependencies from the registry and require network access or the corresponding cache.
