# BiliRecorder third-party dependencies

Date: 2026-11-30

This document summarizes the dependencies actually used by the 0.5.1 Windows package. Full inventories are under `licenses/inventories/`.

## Runtime and media components

| Component | Version | Source | License | Distribution |
| --- | --- | --- | --- | --- |
| BililiveRecorder Core/CLI/Web | v2.20.0 + 2 local commits | https://github.com/BililiveRecorder/BililiveRecorder | GPL-3.0 | Bundled |
| Node.js | 24.22.3 | https://nodejs.org/ | MIT | Bundled executable |
| .NET Runtime | 8.0.0 | https://dotnet.microsoft.com/ | MIT + third-party notices | Bundled |
| FFmpeg | n9.0.2-61-gd59078794d-20261121 | https://ffmpeg.org/ | LGPLv2.1+; build uses version3 option | Bundled executable + DLLs |
| Microsoft Edge WebView2 SDK | 1.0.4370.26 | https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26 | BSD-3-Clause | SDK assemblies bundled; Runtime detected separately |
| Windows Media Player / Screenbox | System-dependent | Microsoft Windows / installed application | Not redistributed by BiliRecorder | Invoked through Windows default association |

## Build-time components

| Component | Version | License | Notes |
| --- | --- | --- | --- | --- |
| Vue | 3.5.46 | MIT | UI runtime dependency |
| Vite | 7.3.8 | MIT | UI build tool |
| TypeScript | 5.8.3 | Apache-2.0 | UI type checking |
| ESLint | 9.39.5 | MIT | UI lint |
| typescript-eslint | 8.74.0 | MIT | UI lint |
| .NET SDK | 8.0.100 | MIT | Build-time only |
| PowerShell | Windows 5.1 | Microsoft system component | Installer runtime |

## npm dependencies

The complete audit covers both lockfile trees, including transitive dependencies:

| Project | Third-party records | Unique name/version pairs | Runtime-distributed | Build-time-only | Dev-only |
| --- | ---: | ---: | ---: | ---: | ---: |
| BiliRecorder UI | 222 | 220 | 5 | 102 | 115 |
| Official WebUI | 333 | 327 | 35 | 168 | 130 |
| Total records | 555 | 475 unique overall | 40 | 270 | 245 |

Engineering results:

- 0 unknown/unlicensed third-party records.
- 0 lockfile-vs-installed license conflicts.
- 0 installed-version mismatches.
- 40/40 runtime-distributed records have dedicated license/notice texts.
- 467 license/notice/copyright files are archived under `licenses/npm-texts/`.
- `@vicons/fa` CC BY 4.0 attribution is included.
- 103 build/dev/platform-optional records have no dedicated text or only a README reference; they are not shipped in the Windows binary and are listed in `licenses/inventories/npm-unresolved.md`.
- 123 BiliRecorder UI lockfile records lack resolved URL/integrity metadata; this is a supply-chain evidence limitation, not an unknown-license finding.

Full evidence: `licenses/inventories/npm-all.md`, `licenses/inventories/npm-license-audit.json`, and `licenses/inventories/npm-license-audit.md`.

## NuGet dependencies

The official CLI resolves 163 package entries. Four are project-owned `BililiveRecorder.*` assemblies. The remaining external packages are listed with version, license expression/URL, repository URL, and local license/notice files in:

- `licenses/inventories/official-cli-nuget.md`
- `licenses/nuget-texts/`

Two packages previously lacked local license metadata. Official repository evidence now confirms both are MIT:

- `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1`
  - Source: https://github.com/Genteure/HierarchicalPropertyDefault
  - License: `licenses/nuget/HierarchicalPropertyDefault-LICENSE.txt`
- `StructLinq/0.28.1`
  - Source: https://github.com/reegeek/StructLinq
  - License: `licenses/nuget/StructLinq-LICENSE.txt`

## Official license references

- GPLv3: https://www.gnu.org/licenses/gpl-3.0.html
- GNU license FAQ: https://www.gnu.org/licenses/gpl-faq.html
- FFmpeg legal checklist: https://ffmpeg.org/legal.html
- Node.js license: https://github.com/nodejs/node/blob/main/LICENSE
- WebView2 SDK: https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26
- .NET Runtime license: https://github.com/dotnet/runtime/blob/main/LICENSE.txt

## Open items

- Exact FFmpeg source revision is identified as `d59078794d80f5256d5def27e10bb5400a13195c`; source archive and binary-member verification are being finalized.
- npm runtime notice texts are complete; remaining text gaps are non-distributed build/dev/platform-optional records listed in `licenses/inventories/npm-unresolved.md`.
- Public source availability and clean-machine rebuild are not complete.
- Legal review is required for combined-work, LGPL, and Installation Information questions.
