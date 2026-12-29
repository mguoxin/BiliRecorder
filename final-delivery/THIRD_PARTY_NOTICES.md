# BiliRecorder third-party notices

Product: BiliRecorder 0.5.1
Distribution status: local release candidate; public distribution is not authorized yet.
Overall license: GPL-3.0 for the combined distribution unless a file states otherwise.

## BililiveRecorder

- Project: BililiveRecorder
- Repository: https://github.com/BililiveRecorder/BililiveRecorder
- Baseline: `v2.20.0` / `a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI submodule: `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data submodule: `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- Copyright: Copyright © 2018-2026 Genteure
- License: GNU General Public License version 3

BiliRecorder is a modified distribution and is not an official BililiveRecorder release. Core modifications are listed in `LICENSE_COMPLIANCE.md` and the separately delivered release notes.

## FFmpeg

- Version: `n9.0.2-61-gd59078794d-20261121`
- License: LGPLv2.1 or later; this build reports `--enable-version3`. GPL parts are not enabled by the reported configure line.
- License texts: `ffmpeg/`
- Build and relinking information: `FFMPEG_SOURCE_AND_RELINK.md`
- Exact upstream commit: `d59078794d80f5256d5def27e10bb5400a13195c` (`g` in the version string is the Git prefix).
- Build provider: BtbN FFmpeg-Builds, release `autobuild-2026-11-21-12-37`.
- Shared archive SHA-256: `499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f`.
- Packaged `ffmpeg.exe` SHA-256: `13b9730a9a87ec17003dcaef572a42c753346f22ce6007300b5494c97769be93`; extracted from the exact archive and matched byte-for-byte.
- Exact source archive and BtbN build scripts are included under `third-party/ffmpeg/`; see `FFMPEG_SOURCE_AND_RELINK.md`.

## Node.js

- Version: 24.22.3
- License: MIT
- Text: `node/LICENSE.txt`

## Microsoft Edge WebView2

- SDK: 1.0.4370.26
- License: BSD-3-Clause
- Texts: `webview2/LICENSE.txt`, `webview2/NOTICE.txt`
- The WebView2 Runtime is detected at install time and is not bundled. The EXE installer downloads the official Microsoft bootstrapper only when the Runtime is missing.

## .NET Runtime

- Version: 8.0.0
- License: MIT and third-party notices
- Texts: `dotnet/LICENSE.txt`, `dotnet/ThirdPartyNotices.txt`

## NuGet packages

- Complete package/version/license/repository inventory: `inventories/official-cli-nuget.md`
- Package-provided license/notice texts copied by the inventory tool: `nuget-texts/`
- `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1`: MIT; official text `nuget/HierarchicalPropertyDefault-LICENSE.txt`
- `StructLinq/0.28.1`: MIT; official text `nuget/StructLinq-LICENSE.txt`

## npm packages

- Complete lockfile audit: 555 third-party package records, 475 unique name/version pairs.
- Runtime-distributed records: 40; all have dedicated license/notice texts.
- Unknown or unlicensed third-party records: 0.
- Lockfile-vs-installed license conflicts: 0.
- Installed-version mismatches: 0.
- Copied package-provided and official supplemental texts: 467 files under `npm-texts/`.
- Complete inventory: `inventories/npm-all.md`; machine-readable audit: `inventories/npm-license-audit.json`.
- Build-time-only, dev-only, and platform-optional records without copied texts are listed in `inventories/npm-unresolved.md`; they are not included in the Windows binary and `node_modules` is not distributed.
- `@vicons/fa` 0.13.0 is CC BY 4.0; attribution and license text are included under `npm-texts/webui/@vicons__fa@0.13.0/`.
- Supply-chain limitation: 123 BiliRecorder UI lockfile records lack resolved URL/integrity metadata; they are listed in `inventories/npm-unresolved.md` and are not runtime-distributed records.

## No warranty

THIS SOFTWARE IS PROVIDED "AS IS" WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. SEE THE GPL-3.0 LICENSE FOR THE COMPLETE TERMS.
