# Development

## Build and run

Rust stable is the only requirement for the core and the board page; SQLite is bundled by `rusqlite`. The desktop app also needs Node for the Tauri CLI.

The page behaves the same in a browser, so work on it there. Run it against a throwaway data folder inside `target/`:

```bash
cd product/akbun-storyboard/workspace
cargo run -- --data target/dev-data serve --open
```

The web files are compiled in with `include_str!`, so restart `serve` after editing `web/`. The repository's `.claude/launch.json` has an `akbun-storyboard` entry that runs the same command on port 4780.

Build the desktop app only for what a browser cannot show (menu, updater, downloads, command setup):

```bash
cd product/akbun-storyboard/workspace/desktop
npm ci
npm run build:app
```

The app lands in `workspace/target/debug/bundle/macos/`. To try the first-launch setup without touching your own command and data, copy it to `Applications/` inside a temporary folder and start its binary with `HOME` set to that folder.

Seed it with a real storyboard from the storyboard skills:

```bash
cargo run -- --data target/dev-data project_import path=/abs/storyboard-output/demo/storyboard.json
```

## Test

Tests cover CRUD and ordering, the revision counter, image type checks and cleanup, skill import/export round-trip, project save/load, moving the image folder, card positions, the command link, and that every listed operation dispatches and every operation named in the docs exists. They need no browser.

```bash
cargo test
node --test web/board.test.js
```

The desktop crate has its own tests, which need the system webview to build:

```bash
cargo test -p akbun-storyboard-desktop
```

Check the MCP server by piping JSON-RPC lines into it:

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | cargo run -q -- --data target/dev-data mcp
```

## Release

`.github/workflows/release-akbun-storyboard.yml` runs `cargo build` with warnings as errors, `cargo test` and the board tests on pull requests. On master it builds the Apple Silicon dmg and standalone archives for macOS, Linux and Windows, creates the tag `akbun-storyboard-v<version>` after every build succeeds, and publishes the release. It then uploads `latest.json` to the fixed tag `akbun-storyboard-updater`, which installed apps poll. Deleting that tag stops updates.

The app build needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, whose public half is in `tauri.conf.json`. Losing the key means installed apps can never be updated again.

The version is `version` under `[workspace.package]` in `workspace/Cargo.toml`, shared by the core and the app. Bump it in the same commit as any change under `workspace/`, or the PR version check fails and master's release stops on the existing tag. `Cargo.lock` is committed because builds use `--locked`.

## Caveats

- Schema changes: `CREATE TABLE IF NOT EXISTS` does not add columns to an existing database. Add a new column to the list in `Store::open` as well.
- The app and the standalone binary have the same name, so in `target/debug` the last one built wins. They answer commands identically.
- The app window has no native `alert`, `confirm` or `prompt`. Use `ask()` and `toast()` in `app.js`.
- Scene numbers in `music` ranges and in `answer_scene` are positions; moving scenes shifts what they point to, as in the skill format.
- `serve` handles one request at a time. Large image uploads block other requests until they finish.
- Big images are not resized. MCP `media_view` falls back to returning the path above 1 MB.
