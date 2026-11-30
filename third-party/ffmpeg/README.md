# FFmpeg provenance and corresponding source

## Exact upstream revision

The bundled version string is:

```text
n9.0.2-61-gd59078794d-20261121
```

The leading `g` is the Git short-hash prefix. The exact upstream commit is:

- Repository: https://github.com/FFmpeg/FFmpeg
- Commit: `d59078794d80f5256d5def27e10bb5400a13195c`
- Short form: `d59078794d`
- Branch: `release/9.0`
- Commit subject: `avcodec/hdrdec: avoid an integer overflow in the input size check`
- Source archive: `FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz`
- Source archive size: 17,357,668 bytes
- Source archive SHA-256: `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68`
- Source tree verification: all 10,424 Git blobs match tree `b3a3d70a26ee5c213e2039b8f61af0a9651fc5ba`; 0 mismatches, 0 missing, 0 extra.

Official commit API: https://api.github.com/repos/FFmpeg/FFmpeg/commits/d59078794d80f5256d5def27e10bb5400a13195c

## Binary build provider

The configuration, compiler string, package layout, and version string match the BtbN FFmpeg-Builds release:

- Provider: https://github.com/FFmpeg-Builds/FFmpeg-Builds
- Release tag: `autobuild-2026-11-21-12-37`
- Build-scripts commit: `7f2a6b1050d302144de8366afa37a75e46f326aa`
- Asset: `ffmpeg-n9.0.2-61-gd59078794d-win64-lgpl-shared-9.0.zip`
- Asset size: 77,746,690 bytes
- Asset SHA-256: `499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f`
- Packaged `ffmpeg.exe` SHA-256: `13b9730a9a87ec17003dcaef572a42c753346cef6007300b5494c97769be93`

The exact build-scripts tree is included under `FFmpeg-Builds/` without `.git`.

## Build configuration

The binary reports:

```text
built with gcc 16.2.0 (crosstool-NG 1.29.0.36_fbb6372)
--prefix=/ffbuild/prefix
--pkg-config-flags=--static
--cross-prefix=x86_64-w64-mingw32-
--arch=x86_64
--target-os=mingw32
--enable-version3
--disable-debug
--enable-shared
--disable-static
--disable-w32threads
--enable-pthreads
--extra-version=20261121
```

The full configuration is recorded in `licenses/ffmpeg/evidence/ffmpeg-version.txt`. The build uses the `lgpl-shared` variant and the `9.0` add-in, which selects `release/9.0`.

## Patches and build scripts

The BtbN build entrypoint at the pinned tag is `build.sh`. It clones FFmpeg, runs `./configure`, `make`, and `make install`. No FFmpeg-core patch step is present in that entrypoint. Dependency patches included by the provider are preserved under `FFmpeg-Builds/patches/` and the exact dependency build scripts are under `FFmpeg-Builds/scripts.d/`.

For an exact local rebuild, use the included source archive and build-scripts tree, and ensure the FFmpeg checkout is at `d59078794d80f5256d5def27e10bb5400a13195c` before running the recorded configure command. Byte-for-byte binary reproduction is not claimed; compiler, dependency, timestamp, and linker differences can change output.

## Relinking

BiliRecorder invokes FFmpeg as a separate executable and dynamically loads the bundled FFmpeg DLLs. A replacement compatible FFmpeg build can be installed without recompiling BiliRecorder by replacing the versioned `runtime/ffmpeg` directory. The tested maintenance procedure is `relink-ffmpeg.ps1` and is documented in `licenses/FFMPEG_SOURCE_AND_RELINK.md`.
