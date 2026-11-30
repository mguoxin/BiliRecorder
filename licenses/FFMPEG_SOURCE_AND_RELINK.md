# FFmpeg source and relinking materials

## Exact source status: RESOLVED

The bundled version is:

```text
ffmpeg version n9.0.2-61-gd59078794d-20261121
```

The leading `g` is the Git prefix. The exact upstream commit is:

- Repository: https://github.com/FFmpeg/FFmpeg
- Commit: `d59078794d80f5256d5def27e10bb5400a13195c`
- Short form: `d59078794d`
- Branch: `release/9.0`
- Subject: `avcodec/hdrdec: avoid an integer overflow in the input size check`
- Official API: https://api.github.com/repos/FFmpeg/FFmpeg/commits/d59078794d80f5256d5def27e10bb5400a13195c

The earlier failed lookup used `gd59078794d`, including the `g` prefix. That was not the commit identifier.

## Binary provenance

The binary matches the BtbN FFmpeg-Builds release:

- Release: https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/tag/autobuild-2026-11-21-12-37
- Build-scripts commit: `7f2a6b1050d302144de8366afa37a75e46f326aa`
- Asset: `ffmpeg-n9.0.2-61-gd59078794d-win64-lgpl-shared-9.0.zip`
- Asset size: 77,746,690 bytes
- Asset SHA-256: `499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f`
- Packaged `ffmpeg.exe` SHA-256: `13b9730a9a87ec17003dcaef572a42c753346cef6007300b5494c97769be93`

The packaged `ffmpeg.exe` was extracted from the exact archive using ZIP Range requests and matched byte-for-byte by SHA-256.

## Included source and build scripts

- `third-party/ffmpeg/FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz` — 17,357,668 bytes, SHA-256 `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68`.
- Source tree verification: 10,424/10,424 Git blobs match tree `b3a3d70a26ee5c213e2039b8f61af0a9651fc5ba`; 0 mismatches, 0 missing, 0 extra.
- `third-party/ffmpeg/FFmpeg-Builds/` at commit `7f2a6b1050d302144de8366afa37a75e46f326aa`
- `third-party/ffmpeg/README.md`
- `licenses/ffmpeg/evidence/ffmpeg-version.txt`
- `licenses/ffmpeg/evidence/ffmpeg-buildconf.txt`
- `licenses/ffmpeg/BtbN-LICENSE.txt`

The pinned BtbN `build.sh` clones FFmpeg, runs the recorded `./configure`, `make`, and `make install`. No FFmpeg-core patch step is present in that entrypoint. Dependency patches are preserved under `third-party/ffmpeg/FFmpeg-Builds/patches/`.

## Build configuration

The binary reports GCC 16.2.0 from crosstool-NG, `x86_64-w64-mingw32`, `lgpl-shared`, `release/9.0`, `--enable-version3`, `--enable-shared`, `--disable-static`, `--disable-debug`, and `--extra-version=20261121`. It does not report `--enable-gpl`, `--enable-nonfree`, `--enable-libx264`, or `--enable-libx265`.

The full configuration is in `licenses/ffmpeg/evidence/ffmpeg-version.txt`.

## Relinking procedure

BiliRecorder invokes FFmpeg as a separate executable and dynamically loads the bundled FFmpeg DLLs. A replacement compatible FFmpeg build can be installed without recompiling BiliRecorder by replacing the versioned `runtime/ffmpeg` directory.

Tested script:

```text
scripts/relink-ffmpeg.ps1
```

Example:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/relink-ffmpeg.ps1 `
  -FFmpegDir "D:\FFmpeg\bin" `
  -InstallRoot "$env:LOCALAPPDATA\BiliRecorder" `
  -SmokeMedia "C:\Media\sample.flv"
```

The script validates the replacement, backs up the installed FFmpeg directory, replaces it, optionally runs Remux and full-decode smoke tests, and restores the previous build on failure. The procedure passed local backup/replacement/Remux/decode smoke testing.

## Remaining limitations

- Byte-for-byte reproduction of the provider binary is not claimed; compiler, dependency, timestamp, and linker differences can change output.
- A clean-machine rebuild of the complete BiliRecorder package was not performed in this release-preparation pass.
- GPL/LGPL combined-work and Installation Information questions still require qualified legal review; this document is engineering evidence, not legal advice.
