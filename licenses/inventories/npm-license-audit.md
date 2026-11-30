# npm dependency/license audit report — BiliRecorder 0.5.1

Generated: 2026-11-30T15:00:16.374Z

**Not legal advice or legal clearance.** This report distinguishes engineering evidence from legal conclusions.

## Scope and method

- Audited both lockfile trees: `project/birecorder-ui/package-lock.json` and `project/BililiveRecorder/webui/source/package-lock.json`.
- Ran isolated `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` installs under `research/stage-10/npm/work/`; product source and `final-delivery/` were not modified.
- Built both frontends in isolation with a Rollup/Vite module-capture plugin to distinguish code actually bundled into distributed static assets from build-time-only and dev-only packages.
- Compared source and isolated installed trees with the lockfiles, inspected package metadata, copied package-provided license/notice/copyright bytes, and recorded SHA-256.
- Registry tarball fetching was disabled for this run; packages absent from both installs are listed with their available lockfile metadata and explicit text-coverage findings.

## Counts

| Metric | BiliRecorder UI | Official WebUI | Total |
| --- | ---: | ---: | ---: |
| Package records including root | 223 | 334 | 557 |
| Third-party package records | 222 | 333 | 555 |
| Unique third-party name@version pairs | 220 | 327 | 475 |
| Runtime-distributed records | 5 | 35 | 40 |
| Build-time-only records | 102 | 168 | 270 |
| Dev-only records | 115 | 130 | 245 |
| Copied text files | 166 | 301 | 467 |
| Registry tarballs fetched / integrity-verified | 0 / 0 | 0 / 0 | 0 / 0 |

## Unknowns, conflicts, and copyleft

- Missing third-party license fields: **0**.
- UNKNOWN/UNLICENSED third-party records: **0**.
- Lockfile-vs-installed/tarball license metadata conflicts: **0**.
- Source or isolated installed-version mismatches: **0**.
- GPL/LGPL/AGPL third-party npm records: **0**. The two project roots are GPL-3.0; the WebUI root has a local GPL-3.0 LICENSE but no license field in package metadata.
- Missing lockfile resolved URLs: **123**; missing integrity hashes: **123**. All are in the BiliRecorder UI lockfile.
- Packages without a dedicated license/notice text: **103**; of these, **8** have only a README reference and **95** have no copied text/reference.
- Runtime-distributed records without a dedicated text: **0**.

### Runtime-distributed text gaps

None.

### Unusual, attribution, weak-copyleft, or GPL/LGPL records

| Project | Package | Version | License | Classification |
| --- | --- | --- | --- | --- |
| BiliRecorder UI | birecorder-ui-prototype | 0.5.1 | GPL-3.0 | project-root |
| BiliRecorder UI | @isaacs/nonrecursive-glob-match | 1.1.0 | BlueOak-1.0.0 | dev-only |
| BiliRecorder UI | minimatch | 11.0.9 | BlueOak-1.0.0 | dev-only |
| BiliRecorder UI | argparse | 2.0.1 | Python-2.0 | dev-only |
| Official WebUI | bililive-recorder-webui | 2.19.0 | GPL-3.0 | project-root |
| Official WebUI | @vicons/fa | 0.13.0 | CC BY 4.0 | runtime-distributed |
| Official WebUI | caniuse-lite | 1.0.30001810 | CC-BY-4.0 | build-time-only |
| Official WebUI | lightningcss | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-android-arm64 | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-darwin-arm64 | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-darwin-x64 | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-freebsd-x64 | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-linux-arm-gnueabihf | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-linux-arm64-gnu | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-linux-arm64-musl | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-linux-x64-gnu | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-linux-x64-musl | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-win32-arm64-msvc | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | lightningcss-win32-x64-msvc | 1.33.0 | MPL-2.0 | build-time-only |
| Official WebUI | minimatch | 10.2.6 | BlueOak-1.0.0 | dev-only |

The lockfiles use both `CC BY 4.0` and `CC-BY-4.0`; this is an expression-format inconsistency, not an installed-metadata conflict. `Python-2.0` and `BlueOak-1.0.0` are unusual but declared. MPL-2.0 records are build-time-only in this audit.

## Required before a complete `THIRD_PARTY_NOTICES.md`

1. Add complete license texts for every runtime-distributed package listed in the text-gap table; README statements such as `MIT © ...` are not full license texts.
2. Review and implement CC BY 4.0 attribution for `@vicons/fa` (runtime-distributed). Review `caniuse-lite` only if build tools/source dependencies are distributed.
3. Decide whether the source distribution includes `node_modules` or build tools. If so, add notices for build-time-only/dev-only packages, including MPL-2.0 tools, Python-2.0, BlueOak-1.0.0, Apache-2.0, BSD, and ISC texts as applicable.
4. Add/confirm the WebUI root GPL-3.0 metadata and copyright notice; retain the existing BiliRecorder/upstream GPL-3.0 notices.
5. Resolve the 123 BiliRecorder UI lockfile records lacking resolved URL/integrity for stronger supply-chain evidence, even though this is not itself a copyright notice obligation.
6. Perform qualified legal review of the final combined distribution, source offer, modification notices, and any file-level copyleft/attribution obligations. This audit does not provide legal clearance.

## Evidence

- Machine-readable audit: `research/stage-10/npm/npm-license-audit.json`
- Complete inventory tables: `research/stage-10/npm/npm-license-inventory.md`
- Copied texts: `research/stage-10/npm/texts/`
- npm ci logs: `research/stage-10/npm/npm-ci-birecorder-ui.log`, `research/stage-10/npm/npm-ci-webui.log`
- Build/module evidence: `research/stage-10/npm/build-birecorder-ui.log`, `research/stage-10/npm/build-webui.log`, `research/stage-10/npm/work/*/build-modules.json`
