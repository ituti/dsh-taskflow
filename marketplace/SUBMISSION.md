# dsh-market Listing Application

## Submission Location

- Marketplace application: [dsh-market/dsh-market](https://github.com/dsh-market/dsh-market). Its [Submit your plugin](https://github.com/dsh-market/dsh-market#submit-your-plugin) page explains that the directory comes from awesome-dsh-plugin and requires submitting to the directory repository.
- Directory repository: [awesome-dsh-plugin/awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin). Follow its [contributing.md](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md).
- Sole submission file: `data/plugins/Oak-liuhj__dsh-taskflow.yml`, with content taken from the file of the same name in this directory. The category is `workflow`; do not modify other entries or the generated README.

## Status (2026-11-18)

- npm: [`dsh-taskflow@0.1.4`](https://www.npmjs.com/package/dsh-taskflow/v/0.1.4) is published, `latest` points to 0.1.4, and standalone production installation and runtime checks passed.
- Published code: [`6174061`](https://github.com/Oak-liuhj/dsh-taskflow/commit/61740612507aee65656dc016f0e9ed470d5cfa92), tag [`v0.1.4`](https://github.com/Oak-liuhj/dsh-taskflow/tree/v0.1.4). [Windows / Ubuntu CI](https://github.com/Oak-liuhj/dsh-taskflow/actions/runs/44236327493) passed.
- This release covers subtask execution records expanded by default, model/tool category display, compatibility with old logs, and the fix for real step numbering; npm 0.1.4 corresponds to tag v0.1.4, and no older version was overwritten.
- Directory PR: [#16424 — Add Oak-liuhj/dsh-taskflow](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/16424), submitted and updated with the 0.1.4 release information and a readable subtask execution record description, awaiting maintainer review. Only our own YAML is added; merge, directory refresh, actual search, and the install entry point each need separate confirmation, and we do not currently claim the plugin is listed in the marketplace.
- Marketplace preparation commit: [`773f45d`](https://github.com/Oak-liuhj/dsh-taskflow/commit/773f45d0cc4db9aaf8b03881ea75c62f63937bf5). Fixed the actual PNG encoding of the historical screenshots and added format validation; the icon and all 5 declared screenshots passed GitHub download and local byte-level checks.
- Pre-submission validation: the directory repository's native `check-submission.mjs` passed on 1 entry, and `validateEntries` passed on a 11,745-entry directory that includes the new entry. This project's `npm run check` passed 71 tests and 12 version boundary checks; the PR's remote validation is determined by the GitHub checks page.

## Specification Checklist

| Requirement | Project correspondence |
| --- | --- |
| A real, public repository created at least one day ago | The repository was created on 2026-11-13 and has layered source, build artifacts, and tests. |
| `dsh-plugin` topic | Set on the GitHub repository. |
| Installable `dsh.bundle` | package.json declares `./cordis.patch.yml`; the plugin ID is `taskflow`. |
| Accurate, non-marketing feature description | A one-sentence description of model planning, a persistent task tree, child sessions created at execution time, recursive delegation, and direct-parent notification. |
| Only our own YAML is added | Uses the standard file name, the valid `workflow` category, and Chinese and English descriptions; no custom `npm:` field is written. |
| GitHub-hosted bitmap | `assets/icon.png` is a 180×180 PNG. |
| Screenshots declared in the author repository | The root `screenshots.json` references 5 in-repository PNGs whose extensions match the actual encoding; these are historical alpha screenshots from a labelled development acceptance environment and are not claimed to be 0.1.4 native-host screenshots. |
| npm linked to the code repository | The published package's `repository.url` is `git+https://github.com/Oak-liuhj/dsh-taskflow.git`, and the marketplace links it automatically. |
| Host compatibility is checkable | `engines.dsh` matches the DSH peer range; exactly verified against 0.2.1-rc.3, 0.2.2-rc.2, and 0.2.2-rc.3, with no claim of covering all future versions. |

## PR Body

Title: `Add Oak-liuhj/dsh-taskflow`

Adds one `workflow` entry for [dsh-taskflow](https://github.com/Oak-liuhj/dsh-taskflow), published as [dsh-taskflow@0.1.4](https://www.npmjs.com/package/dsh-taskflow/v/0.1.4).

The plugin keeps a model-planned task tree in a persistent ledger independently of the host's `todo_write` projection. Planning alone does not create every child session: sessions are created when their tasks start. Tasks can delegate recursively within configured depth and concurrency limits. Child progress stays in its task session, with expanded readable records for public model output, tool inputs/results and stage findings; the final result notifies the direct parent without a separate parent review gate. Conversation updates edit the existing tree across turns.

Reviewer entry points: `src/storage/task-store.mjs`, `src/domain/task-service.mjs`, `src/application/task-runtime.mjs`, `src/server/planning-check.mjs` and `src/server/inline-sessions.mjs`.

The repository declares `dsh.bundle.patch`, has the `dsh-plugin` topic, and was created on 2026-11-13. The npm package's `repository` points to this exact repository. The icon is a GitHub-hosted PNG; author-owned `screenshots.json` declares historical alpha development-shell screenshots, explicitly labelled in the README. These are not full-host screenshots of 0.1.4.

Validation: 71 source tests, 12 host version boundary checks, isolated production tarball installation and deterministic real AgentLoop integration. Exact-host checks cover 0.2.1-rc.3, 0.2.2-rc.2 and 0.2.2-rc.3, each with 20 server integration tests and 4 actual-client/SlotCore tests; Windows and Ubuntu release CI passed. Registry download matches the tested tarball (SHA-256 `e13e319c9b8dbff6e236482f5fa275e79ca823e5ba24da588c2a74db91d6e1f4`). Full production-model behavior and native desktop visual acceptance are not claimed; scope is recorded in `docs/acceptance.md`.

Only `data/plugins/Oak-liuhj__dsh-taskflow.yml` is added. No other entries or generated READMEs are changed. No manual npm mapping field is added.

## Post-Merge Verification

After the maintainer merges, check that the directory build, index refresh, and marketplace search results point to the correct repository and npm package. The directory may refresh with a delay; a published npm package does not mean the directory has listed it, and a created PR does not mean it has been merged.
