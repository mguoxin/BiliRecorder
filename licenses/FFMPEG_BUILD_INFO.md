# FFmpeg bundled build information

## Binary identity

- Version: `n9.0.2-61-gd59078794d-20261121`
- Exact upstream commit: `d59078794d80f5256d5def27e10bb5400a13195c`
- Short source identifier: `d59078794d` (`g` in the version string is the Git prefix)
- Branch: `release/9.0`
- Platform: Windows x64 shared build
- `ffmpeg.exe` size: 553,984 bytes
- `ffmpeg.exe` SHA-256: `13b9730a9a87ec17003dcaef572a42c753346cef6007300b5494c97769be93`

## Build provider and archive

- Provider: BtbN FFmpeg-Builds
- Release tag: `autobuild-2026-11-21-12-37`
- Build-scripts commit: `7f2a6b1050d302144de8366afa37a75e46f326aa`
- Asset: `ffmpeg-n9.0.2-61-gd59078794d-win64-lgpl-shared-9.0.zip`
- Asset size: 77,746,690 bytes
- Asset SHA-256: `499fa5e468f9ea6a4d38647f81f9ca4a9ac33655f30faf54b7a800ca9f4d6e5f`
- Archive digest source: GitHub Releases API asset digest
- Member verification: the packaged `ffmpeg.exe` was extracted from the exact archive with ZIP Range requests; its SHA-256 matches the packaged file.

## Toolchain and configuration

- Compiler: `gcc 16.2.0 (crosstool-NG 1.29.0.36_fbb6372)`
- Target: `x86_64-w64-mingw32-`
- Variant: `lgpl-shared`
- Add-in: `9.0` (`release/9.0`)
- `--enable-version3`
- `--enable-shared`
- `--disable-static`
- `--disable-debug`
- `--disable-w32threads`
- `--enable-pthreads`
- `--extra-version=20261121`
- `--enable-gpl`, `--enable-nonfree`, `--enable-libx264`, and `--enable-libx265` are absent from the reported configuration.

The full version/configuration output is preserved in `licenses/ffmpeg/evidence/ffmpeg-version.txt`.

## Source and build materials

- Exact FFmpeg source archive: `third-party/ffmpeg/FFmpeg-d59078794d80f5256d5def27e10bb5400a13195c.tar.gz`
- Source archive size: 17,357,668 bytes
- Source archive SHA-256: `0225d764da866fa9bb8412eebb64a1123fc870e50f949dac5a99ca47093baf68`
- Source tree verification: 10,424/10,424 Git blobs match tree `b3a3d70a26ee5c213e2039b8f61af0a9651fc5ba`.
- Exact BtbN build-scripts tree: `third-party/ffmpeg/FFmpeg-Builds/`
- Provider license: `licenses/ffmpeg/BtbN-LICENSE.txt`
- Dependency patches and scripts are preserved in the BtbN tree.
- No FFmpeg-core patch step is present in the pinned BtbN `build.sh`; dependency patches are under `patches/`.

Byte-for-byte reproduction is not claimed. The exact source revision, provider archive, build scripts, configuration, and relinking procedure are provided as Corresponding Source and maintenance materials.
