# BiliRecorder license compliance report

Date: 2026-11-30
Scope: engineering evidence for BiliRecorder 0.5.1; not legal advice.

## Executive status

| Area | Status | Evidence / remaining work |
| --- | --- | --- |
| BililiveRecorder GPL-3.0 text and copyright | PASS | Full GPL text and upstream copyright retained |
| Core modification notices | PASS | Two commits documented with dates and hashes |
| Exact Core source | PASS locally | Source bundle contains upstream `7b9b359` and both submodules |
| Clean-machine rebuild from source | NOT TESTED | Required before public release |
| Public Corresponding Source availability | BLOCKED | No public repository or source URL exists yet |
| FFmpeg license texts | PASS | LGPLv2.1/v3 and GPLv3 texts included |
| FFmpeg exact Corresponding Source | PASS locally | Commit `d59078794d80f5256d5def27e10bb5400a13195c`; 10,424 blobs verified; source archive SHA-256 `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68` |
| FFmpeg relinking procedure | PASS locally | `scripts/relink-ffmpeg.ps1` tested with Remux/decode smoke |
| Node.js license | PASS | MIT text included |
| WebView2 SDK license | PASS | BSD-3-Clause license and notice included |
| .NET license | PASS | MIT and third-party notices included |
| NuGet inventory | PASS | 163 packages; repository/license metadata and 34 package-provided texts |
| Previously unknown NuGet packages | PASS | Both officially MIT; texts archived |
| npm inventory | PASS | 555 third-party records; 0 unknown licenses; 0 metadata conflicts; 467 texts archived |
| Complete npm notice bundle | PASS for distributed runtime | 40/40 runtime-distributed records have dedicated texts; non-distributed gaps listed separately |
| Appropriate Legal Notices in UI | PASS engineering evidence | Settings page now displays copyright, GPL-3.0, no-warranty and FFmpeg notices; legal review still required |
| GPL Installation Information | LEGAL REVIEW | No hardware lock observed; User Product analysis requires counsel |
| Installer licensing | PASS engineering evidence | GNU FAQ states installer and installed files are separate works |
| Authenticode signing | NOT DONE | Known release limitation |

## BililiveRecorder GPL obligations

### Verified engineering facts

- Upstream baseline: `v2.20.0` / `a27640a33bcc35e09c76111c14e1d3627805e483`.
- Core branch: `birecorder/stage-2-runtime-cookie`.
- Core HEAD: `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8`.
- Local commits:
  - `3a81809590251f338673602356f18548036b36ed` — runtime Cookie handling.
  - `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` — disk-full write-failure test.
- `LICENSE` and `Directory.Build.props` are unchanged relative to `v2.20.0`.
- The source snapshot includes the exact Core source, WebUI submodule, test-data submodule, BiliRecorder source, build scripts, tests, and lockfiles.

### GPLv3 sections 5 and 6

The official GPLv3 text requires modified works to carry prominent modification/date notices, remain under GPLv3 as a whole, and provide machine-readable Corresponding Source when object code is conveyed. The local source bundle and modification records address the engineering inputs, but public conveyance still requires a clean repository/source URL and a verified rebuild.

## FFmpeg

The bundled binary reports:

```text
ffmpeg version n9.0.2-61-gd59078794d-20261121
configuration includes --enable-version3 --enable-shared --disable-static
configuration does not report --enable-gpl
```

FFmpeg's official legal page recommends dynamic linking, exact corresponding source, a changes diff, and an explanation of the compile configuration. The current package uses FFmpeg as a separate dynamically linked executable/DLL set, not a static library.

The version string contains `gd59078794d`; the leading `g` is the Git prefix. The exact upstream commit is `d59078794d80f5256d5def27e10bb5400a13195c` on `release/9.0`. The earlier API query incorrectly included the `g` prefix.

The binary matches BtbN FFmpeg-Builds release `autobuild-2026-11-21-12-37`, build-scripts commit `7f2a6b1050d302144de8366afa37a75e46f326aa`, shared archive SHA-256 `499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f`. The packaged `ffmpeg.exe` was extracted from the exact archive with ZIP Range requests and matched SHA-256 `13b9730a9a87ec17003dcaef572a42c753346cef6007300b5494c97769be93`.

The exact FFmpeg source archive, BtbN build scripts, dependency patches, configuration evidence, and relinking procedure are included. Byte-for-byte provider-binary reproduction is not claimed.

## NuGet

The inventory now records package name, version, license expression/URL, repository URL, and package-provided license/notice files. Thirty-four package-provided texts are copied under `licenses/nuget-texts/`.

The two previously unresolved external packages are:

- `HierarchicalPropertyDefault/0.1.4-beta-g75fdf624b1` — MIT; official repository `https://github.com/Genteure/HierarchicalPropertyDefault`; official license archived.
- `StructLinq/0.28.1` — MIT; official repository `https://github.com/reegeek/StructLinq`; official license archived.

The four `BililiveRecorder.*` entries marked UNKNOWN are project-owned assemblies, not external NuGet packages.

## npm

The UI and official WebUI lockfiles contain 222 and 333 third-party records respectively. The audit found 0 unknown/unlicensed records, 0 license metadata conflicts, and 0 installed-version mismatches. All 40 runtime-distributed records have dedicated license/notice texts; 467 text files are archived under `licenses/npm-texts/`. Non-distributed build/dev/platform-optional gaps and 123 UI lockfile records without resolved URL/integrity are listed in `licenses/inventories/npm-unresolved.md`.

## Windows installer and Installation Information

Engineering facts:

- The installer is per-user, `asInvoker`, and installs into user-writable directories.
- It does not use hardware locks, secure boot, remote attestation, signature verification, or device-bound authorization keys.
- Users can replace the installed application files and bundled FFmpeg runtime.
- The source and build scripts are provided separately.

The GNU GPL FAQ states that an installer and the files it installs are separate works, so the installer itself does not need to be GPL-licensed merely because it installs GPL software. GPLv3 Installation Information applies to covered works conveyed in or with a User Product in a transaction transferring that User Product. Whether a particular distribution scenario falls within that definition is a legal question. No legal conclusion is made here.

## Required human/legal review before public release

1. Confirm the public repository/source delivery method satisfies GPLv3 section 6.
2. Publish the included exact FFmpeg source archive and build scripts alongside the binary release.
3. Review combined-work, LGPL, and Installation Information questions with qualified counsel.
4. Review remaining non-distributed dependency records if future releases ship build tools or `node_modules`.
5. Complete a clean-machine rebuild from the public source bundle.
