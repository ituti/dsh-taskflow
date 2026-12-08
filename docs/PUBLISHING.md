# npm and Plugin Marketplace Final Release

This document describes the release and marketplace listing process. **0.1.4 was published to npm on 2026-11-18, and `latest` is 0.1.4**; anonymous download, standalone production installation, and a real AgentLoop test against the registry package have been verified. Subsequent npm releases must increment the version number and must not overwrite an already published version. npm, the GitHub tag, the optional GitHub Release assets, and the marketplace listing are verified separately.

dsh-market itself is the marketplace application; its [official submission guide](https://github.com/dsh-market/dsh-market#submit-your-plugin) requires submitting a directory entry to `awesome-dsh-plugin/awesome-dsh-plugin`; do not submit plugin entries to the marketplace application repository. The current application and checks are described in [SUBMISSION.md](../marketplace/SUBMISSION.md).

The release commit for 0.1.4 is `61740612507aee65656dc016f0e9ed470d5cfa92`, the tag is `v0.1.4`, and both the Windows and Ubuntu CI runs passed. The marketplace application is still [#16424](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/16424), with the feature description and release verification record updated; PR submission, merge, and the marketplace refresh are verified separately.

## Version and Compatibility

- npm published version: `0.1.4`; npm dist-tag: `latest`.
- Host requirement: `>=0.2.1-rc.3 <1.0.0-0 || >=0.2.2-0 <1.0.0-0 || >=0.2.3-0 <1.0.0-0 || >=0.3.0-0 <1.0.0-0`.
- `engines.dsh` matches the required DSH peer range; the dev dependency stays on the `0.2.2-rc.2` baseline.
- DSH checks use `includePrerelease: true`; `∩` is used only to explain range intersection and must not be written into SemVer fields.
- The declared range does not mean every host version has been tested. Automation records, host versions, and the remaining native UI / real-model acceptance are covered in [acceptance.md](./acceptance.md).

## Local Build and Packaging

```sh
npm ci --ignore-scripts
npm run build
npm run check
npm run check:package
npm run check:hosts
```

`check:release` checks the final version, tag, host range boundaries, peer, README, entry points, license, icon, and marketplace metadata. `check:package` packs and installs the actual tgz outside the repository, verifies the production entry point, the client ModuleLoader, and the real AgentLoop integration with a fixed model, and outputs `dist/package-report.json` and `dist/SHA256SUMS.txt`. The packed size limit is 128 KiB and the unpacked size limit is 512 KiB.

The full PRD, development screenshots, JSX/CSS sources, tests, and scripts are not included in the npm runtime package. Users installing the package do not need to build. Rely on the final package report for this release; do not reuse the hashes or sizes of alpha packages.

## Native Host Acceptance

Install the final tgz in an isolated profile, and check the plugin title/icon/details, the right-side task slot, the left-side tool view, multi-turn planning with a real model, child sessions and grandchild sessions, direct-parent notification, and plan recovery after a restart. Test at the minimum supported host version and the host version actually in use, and record the versions and results.

The development acceptance shell, the SemVer boundary tests, and the fixed-model AgentLoop tests cannot replace full native UI and real-model acceptance. Keep the production profile configuration, native sessions, and task ledger.

## Release Steps

1. Review the diff and the acceptance records, and sync the source, lockfile, build artifacts, documentation, license, and assets. Push the complete code to GitHub, confirm that the remote CI passes, and add the `dsh-plugin` topic.
2. For a subsequent release, first increment the version in package.json, the lockfile, and the documentation, query the official registry to confirm that the version is not taken, then check the local npm login and publish permissions. Credentials and verification codes must not enter the repository or logs. Below, `$taskflowVersion` refers to the new version being released this time; do not run these steps again against the already published 0.1.4.
3. Publish using the same tgz that already passed installation verification:

   ```powershell
   npm whoami --registry=https://registry.npmjs.org/
   $taskflowVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
   $taskflowArchive = (Resolve-Path "dist/dsh-taskflow-$taskflowVersion.tgz").Path
   npm publish "$taskflowArchive" --tag latest --access public --registry=https://registry.npmjs.org/ --ignore-scripts
   npm view "dsh-taskflow@$taskflowVersion" version engines dist-tags repository dist --json --registry=https://registry.npmjs.org/
   ```

4. Anonymously download the target version from the official registry, confirm that the tarball hash matches the final candidate, then install the exact version in an isolated profile. If npm returns HTTP 202 and says it is processing, wait until the public repository shows it before verifying; do not republish just because of a brief 404. Mirror sync and the installer's minimum publish-age window can also cause brief unavailability, so verify the version, tag, and installed manifest separately.
5. Push the corresponding version tag; if you need a GitHub Release as an installation source, then create the Release and upload the same tgz, SHA256SUMS, and package report. A Release asset is not a prerequisite for directory listing of an npm-sourced plugin; if none is created, do not claim that download assets exist.
6. Submit `marketplace/Oak-liuhj__dsh-taskflow.yml` according to the [marketplace contributing guide](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md). Add only your own entry; do not hand-edit the generated README of the directory. The repository must be at least one day old and contain real code and a `dsh.bundle.patch`. This project is categorized as `workflow`, uses a GitHub-hosted PNG icon, and declares its screenshots in the root `screenshots.json`.
7. Record separately the npm publish, the Release download, the marketplace PR, the merge, the directory refresh, and the actual searchable/installable result. npm and the directory are linked through the published package's `repository`; do not add an `npm:` field to the marketplace YAML.

## User Updates

After installing by registry package name, the host plugin details' "Recheck" queries for new versions and "Update" installs the specified compatible version. You can also run:

```sh
dsh plugin --profile web add dsh-taskflow@0.1.4
```

Replace `web` with the actual profile. Git, local directory, and tgz installations do not use the host's npm registry update list, so new sources must be installed manually. Do not use a version exemption to forcibly bypass unmet host requirements.

## Ongoing Maintenance

An already published npm version cannot be overwritten. To fix something, increment the version, rebuild, and verify the final tgz. Keep the package name, root export, ModuleLoader ID, Cordis plugin ID, and data directory stable; do not clear or rebuild the task ledger because of a version number change.
