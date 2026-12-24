# Release from package.json version

## Decision

The GitHub Actions workflow reads `version` from `workspace/package.json`, and a master push that touches the workspace builds an unsigned arm64 dmg through `tauri-action`, which publishes the release and its tag `akbun-screenshot-v<version>`. The release notes include the xattr command for bypassing Gatekeeper.

## Reason

- Keeping the version in `package.json` means one file drives the app metadata, the tag, and the release name, and version bumps are reviewed in the same PR as the change. This mirrors the release workflow already proven by akbun-k8supgradeview.
- The release is created only after the tests and the build pass, so a tag only exists for a version that actually built.
- Paying for an Apple Developer certificate is not worth it for a personal tool, so the dmg ships unsigned and the release notes carry the one-line `xattr -cr` fix for the "damaged and can't be opened" Gatekeeper error.
- The PR verify job runs the page tests and the core crate tests on ubuntu, so the runner needs no GTK or WebKit and PR feedback stays fast.
