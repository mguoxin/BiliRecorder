# Public release checklist

## Repository

- [ ] User approves public repository creation and visibility.
- [ ] Create a clean repository; do not push the current development root history.
- [ ] Include only audited source, documentation, tests, license, and notices.
- [ ] Exclude logs, runtime data, caches, build output, test media, installers, and worktrees.
- [ ] Preserve upstream GPL-3.0 license and copyright notices.
- [ ] Publish `UPSTREAM_AND_MODIFICATIONS.md` with exact commits and dates.
- [ ] Run secret scanning on the clean repository and full reachable history.
- [ ] Enable branch protection, issue templates, security policy, and dependabot as appropriate.

## Source

- [ ] Pin upstream v2.20.0 and both submodule commits.
- [ ] Include exact BiliRecorder and Core patch commits.
- [ ] Include complete source needed to build the release.
- [ ] Include lock files, build scripts, installer scripts, and build documentation.
- [ ] Generate `BiliRecorder-vX.Y.Z-source.zip` from the release tag.
- [ ] Verify a clean-machine build from the source bundle.

## Third-party compliance

- [ ] Include full GPL-3.0 text.
- [ ] Include complete NuGet license inventory and required texts.
- [ ] Include complete npm license inventory and required texts.
- [ ] Include Node.js license text.
- [ ] Include FFmpeg license text and any required source/relinking materials.
- [ ] Include WebView2 SDK/runtime license and notice texts.
- [ ] Obtain legal review for combined-work, LGPL, and Installation Information questions.

## Package

- [ ] Remove MockGateway and test fixtures from production package.
- [ ] Remove PDB files and developer path residues.
- [ ] Confirm no Cookie, token, password, account data, logs, or local settings are present.
- [ ] Confirm version, manifest, entry point, and source commits match the release tag.
- [ ] Sign main executables and installer with a trusted certificate.
- [ ] Test ZIP integrity, installation, upgrade, rollback, uninstall, and recovery.
- [ ] Generate SHA-256 for all release assets.

## Acceptance

- [ ] Final product acceptance completed.
- [ ] Real Bilibili recording completed with user authorization.
- [ ] Long-running soak completed and reviewed.
- [ ] Known limitations documented without overstating stability.
- [ ] User approves release as pre-release or stable.

## Publication

- [ ] User approves GitHub Release publication.
- [ ] Upload package, checksums, and Corresponding Source.
- [ ] Mark candidate versions as pre-release.
- [ ] Verify download links from an unauthenticated browser.
- [ ] Point Qoder Sites download buttons to the approved Release URL.
- [ ] Publish release notes and announce only after user approval.
