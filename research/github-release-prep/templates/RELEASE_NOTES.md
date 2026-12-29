# Release notes template

## BiliRecorder vX.Y.Z[-rc.N]

Release type: Pre-release / Stable (select one; do not mark a candidate as stable)

### Summary
- 

### Added
- 

### Changed
- 

### Fixed
- 

### Security and privacy
- 

### Verification
| Check | Result | Evidence |
| --- | --- | --- |
| Source and package version alignment | PASS / FAIL / NOT_CHECKED | |
| ZIP/TAR integrity | PASS / FAIL / NOT_CHECKED | |
| SHA-256 manifest | PASS / FAIL / NOT_CHECKED | |
| Install / upgrade / rollback / uninstall | PASS / FAIL / NOT_CHECKED | |
| Offline synthetic recording | PASS / FAIL / NOT_CHECKED | |
| Real Bilibili authorization and recording | PASS / FAIL / WAITING_FOR_USER_AUTHORIZATION | |
| Long-running soak | PASS / FAIL / RUNNING / NOT_CHECKED | |
| Secret and local-path scan | PASS / FAIL / PARTIAL | |
| Authenticode signatures | PASS / FAIL / NOT_CHECKED | |
| GPL Corresponding Source | PASS / FAIL / PARTIAL | |
| Third-party notices | PASS / FAIL / PARTIAL | |

### Downloads
- Windows x64 ZIP: `BiliRecorder-vX.Y.Z-win-x64.zip`
- SHA-256: `SHA256SUMS.txt`
- Corresponding Source: `BiliRecorder-vX.Y.Z-source.zip`

### Source baseline
- BiliRecorder commit: `<full-sha>`
- Upstream tag: `v2.20.0`
- Upstream commit: `a27640a33bcc35e09c76111c14e1d3627805e483`
- Core patch commit(s): `<full-sha>`
- WebUI submodule: `08fd0be31c7d4a496f9202199ff3b4a9e05e8d56`
- test-data submodule: `28aa6c68ae6abf3242e42db703ef1676ecbb22fd`

### Known limitations
- 

### Upgrade notes
- 

### Checksum verification
```powershell
Get-FileHash .\BiliRecorder-vX.Y.Z-win-x64.zip -Algorithm SHA256
```
