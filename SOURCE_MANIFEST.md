# BiliRecorder 0.5.1 Corresponding Source candidate

This snapshot is generated from exact Git commits and contains source, build scripts, tests, technical documentation, assets, and licenses. It excludes build output, dependency caches, runtime tokens, user recordings, historical test result snapshots, internal agent instructions and planning/decision documents, release binaries, release checksum documents, and developer .git directories.

## Source commits

- BiliRecorder root repository: `572072d0e47d5d710cbec6f543e650e80a1bb2eb` on `stage-2`
- BililiveRecorder upstream repository: `7b9b359d8bf8f6bc277af1319dc5a92a9b07cfd8` on `birecorder/stage-2-runtime-cookie`
- Upstream baseline tag: `v2.20.0`
- Upstream baseline commit: `a27640a33bcc35e09c76111c14e1d3627805e483`
- WebUI submodule: `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data submodule: `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`

## Layout

- `project/birecorder-*`: BiliRecorder-added source, including the graphical installer.
- `project/BililiveRecorder`: official source plus local Core patches.
- `project/BililiveRecorder/webui/source`: official WebUI submodule.
- `project/BililiveRecorder/test/data`: official test-data submodule.
- `assets/`, `docs/`, `scripts/`, `licenses/`, `tests/`: resources, documentation, tools, licenses, and tests.

Release binaries, release notes, screenshots, and checksum manifests are distributed separately in `final-delivery/` and `release/`.

## Build

See `docs/BUILD.md`. Public distribution still requires a clean-machine rebuild, professional secret scanning of the public repository history, exact FFmpeg Corresponding Source or a compliant written offer, complete notice review, and legal review where required.
