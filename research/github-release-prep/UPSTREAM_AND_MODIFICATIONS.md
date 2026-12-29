# Upstream and modifications

## Baseline

| Item | Value |
| --- | --- |
| Upstream repository | https://github.com/BililiveRecorder/BililiveRecorder |
| Upstream tag | `v2.20.0` |
| Upstream commit | `a27640a33bcc35e09c76111c14e1d3627805e483` |
| WebUI submodule | `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56` |
| test-data submodule | `28aa6c68ae6abf3242e42db703ef1676ecbb22fd` |
| Upstream license | GPL-3.0 |
| Upstream copyright | Copyright © 2018-2026 Genteure |

## Upstream modifications in the 0.4.2 candidate

| Commit | Date | Change |
| --- | --- | --- |
| `3a81809590251f338673602356f18548036b36ed` | 2026-11-29 | Keep runtime cookies out of configuration and logs |
| `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` | 2026-11-29 | Add disk-full write failure cleanup coverage |

Changed upstream files:

- `BililiveRecorder.Core/Config/ConfigParser.cs`
- `test/BililiveRecorder.Core.UnitTests/Config/RuntimeCookieTests.cs`
- `test/BililiveRecorder.Flv.Tests/FlvTests/WriterTests.cs`

The upstream `LICENSE` and `Directory.Build.props` were not modified relative to v2.20.0.

## BiliRecorder-added components

- `project/birecorder-shell`: WinForms/WebView2 desktop shell.
- `project/birecorder-gateway`: loopback gateway, backend host, security and file APIs.
- `project/birecorder-ui`: Vue custom UI.
- `project/birecorder-media`: Remux and integrity tools.
- `project/birecorder-installer`: install, upgrade, rollback, uninstall and recovery scripts.
- `docs`, `tests`: architecture, user documentation and project tests.

## Distribution statement

BiliRecorder is a modified distribution, not an official BililiveRecorder release. The combined distribution is provided under GPL-3.0. Every binary release must link to or include the exact Corresponding Source, including upstream source, local patches, submodule contents, build scripts and lock files.

This document is an engineering notice, not legal advice. Final licensing conclusions require review of the actual release composition and distribution method.
