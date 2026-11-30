# BiliRecorder third-party notices

Product: BiliRecorder
Distribution status: local release candidate; public distribution is not authorized yet.
License: GPL-3.0 for the combined distribution unless a file states otherwise.

## Upstream project

- Project: BililiveRecorder
- Repository: https://github.com/BililiveRecorder/BililiveRecorder
- Baseline tag: `v2.20.0`
- Baseline commit: `a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI submodule: `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data submodule: `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`
- Copyright: Copyright © 2018-2026 Genteure
- License: GNU General Public License version 3

## Modifications

BiliRecorder is a modified distribution and is not an official BililiveRecorder release.

Known Core modifications through 2026-11-30:

- `3a81809590251f338673602356f18548036b36ed`: keep runtime cookies out of configuration and logs.
- `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`: add disk-full write-failure cleanup coverage.

BiliRecorder-added components include the Windows desktop shell, loopback gateway, custom UI, media tools, installer scripts, tests, and documentation. The 0.5.0 brand theme and application icon were added on 2026-11-30.

## Bundled third-party components

- .NET Runtime 8.0.0: MIT and third-party notices; see `dotnet/`.
- Node.js v24.22.3: Node.js license; see `node/`.
- Microsoft Edge WebView2 SDK 1.0.4370.26: BSD-3-Clause license and notice; see `webview2/`. The WebView2 Runtime is detected at install time and is not downloaded by the installer.
- FFmpeg `n9.0.2-61-gd59078794d-20261121`: LGPLv3/GPLv3 license texts and upstream license overview; see `ffmpeg/`. The bundled build configuration includes `--enable-version3`; no separate FFmpeg source bundle or relinking procedure has yet been verified for public distribution.
- NuGet and npm dependencies: generated inventories are release-preparation artifacts and must be reviewed before public distribution.

## Corresponding Source

Every public binary release must provide machine-readable Corresponding Source under GPL-3.0, including the exact BiliRecorder source, upstream source and patches, submodule contents at the pinned commits, lock files, build scripts, and scripts required to build, install, run, and modify the distributed version.

The current local candidate does not yet include a complete Corresponding Source bundle. Do not distribute it publicly until the release checklist is complete.

## No warranty

THIS SOFTWARE IS PROVIDED "AS IS" WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. SEE THE GPL-3.0 LICENSE FOR THE COMPLETE TERMS.
