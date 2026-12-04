# Development

## Run

The web app needs only node 22+. It reads the emulator's files from `~/.aws/emulator/<port>/`, or from `EMULATOR_HOME`:

```bash
cd product/akbun-aws-emulator-console/workspace && npm run web
```

Without an emulator, start the mock first with the same `EMULATOR_HOME`. It serves HTTPS on 9297 with its own CA and writes the same three files the emulator does:

```bash
EMULATOR_HOME=/tmp/akbun-mock-emulator npm run mock
```

The mock's RDS holds busy statuses (`creating`, `modifying`, `deleting`, `stopping`, `starting`, `rebooting`) for `MOCK_DELAY_MS` (default 5000) so the spinner and auto-refresh can be seen. The emulator itself uses 300 ms. Tests start the mock with no delay unless a test asks for one.

The desktop app also needs Rust. `npm start` runs `tauri dev`; devtools open in debug builds.

```bash
npm install && npm start
```

## Test

Node tests cover SigV4 against the official test vectors, the protocol builders, DynamoDB JSON, and server.mjs end to end against the mock (CA verification, Host and header checks, a signed S3 round trip). The mock needs `openssl`.

```bash
npm test
```

The core crate has no Tauri dependency:

```bash
npm run test:rust
```

## Emulator updates

AWS Emulator ships releases almost daily. `workspace/emulator-baseline.json` holds the release and CLI options the console was last checked against. `node workspace/scripts/emulator-changes.mjs` compares it with the emulator's GitHub releases and the options table of the CLI reference. It reports bullets that name a service the console calls (read from `src/services/*.js`), `feat:` bullets, and added or removed options; `--update` moves the baseline. Any manual change that touches emulator behavior follows the same loop; see [../AGENTS.md](../AGENTS.md).

`.github/workflows/verify-akbun-aws-emulator-console.yml` runs this every Monday. When something is relevant and no `emulator-update/*` PR is open, Claude Code (`anthropics/claude-code-action`) updates the console, the mock and the tests, bumps the patch version with a release note, moves the baseline and opens a PR. It needs the repository secret `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`); without it the job fails and the report stays in the run summary. GitHub starts no `pull_request` workflow for a PR opened with `GITHUB_TOKEN`, so the job then dispatches `release-akbun-aws-emulator-console.yml` on the update branch; a dispatch off master runs only its verify job (npm test, cargo test). The repository-wide PR checks in `verify-pull-request.yml` still do not run on that PR.

## Release

`.github/workflows/release-akbun-aws-emulator-console.yml`: pull requests run both test commands on ubuntu; a master push builds the dmg and the NSIS installer with tauri-action and moves `latest.json` to the fixed tag `akbun-aws-emulator-console-updater`, which the updater polls. Bump `version` in `workspace/package.json` with every change under `workspace/`, or tauri-action republishes over the old release, and write `workspace/release-notes/<version>.md` naming the AWS Emulator release it was checked against (`test/release-notes.test.mjs` fails without it). The publish job builds the GitHub release body from that file, the install steps, and `.github/scripts/release-notes.sh`, which lists the PRs since the previous `akbun-aws-emulator-console-v*` tag and links the compare view with the code diff.

The updater key pair is `~/.tauri/akbun-aws-emulator-console.key` (no password). The private key goes to the repository secret `TAURI_SIGNING_PRIVATE_KEY_AWSEMULATORCONSOLE`; losing it means installed copies can never update again.

## Caveats

- The emulator makes a new CA and new keys on every start. Never cache either; both backends read them per request.
- rustls refuses a self-signed CA used directly as the server certificate. The mock issues a CA and a leaf so the desktop path can be tested the same way as the real emulator.
- `confirm()` and `alert()` do nothing in the Tauri webview; use `consoleUi.modal`.
- A script-tag file that destructures another file's exports at top level breaks every control at once. Keep each file inside its IIFE.
- The mock checks the access key, not the signature, and answers only the operations the console calls. A change that passes against the mock still needs a run against the real emulator.
- The emulator does not enforce IAM like AWS. Signing in as an IAM user changes who calls, not what is allowed.
