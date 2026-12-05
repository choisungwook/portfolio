# Release notes

One file per version, named after `version` in `package.json` (`0.1.0.md`). The release workflow puts the file at the top of the GitHub release, then appends the install steps, the pull requests that touched this product since the previous `akbun-aws-emulator-console-v*` tag, and a compare link with the code diff against that tag. `test/release-notes.test.mjs` fails when the file for the current version is missing.

Each file names the AWS Emulator release it was checked against, taken from the emulator's GitHub releases (`aws/aws-emulator`), so a reader knows which emulator behavior the notes describe.

| File | Summary |
|---|---|
| [0.1.0.md](0.1.0.md) | First release: nine services, sign-in, settings, `-a off` support |
| [0.2.0.md](0.2.0.md) | Region menu in the top bar; account menu no longer shows "null" |
