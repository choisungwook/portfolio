# YouTube upload

Signing in, keeping several channels, and sending a rendered file. The user-facing steps are in [docs/04-youtube-upload.md](../../docs/04-youtube-upload.md).

## Where the code is

| Part | File | What it holds |
|---|---|---|
| Flow | `src-tauri/crates/youtube/` | OAuth sign in, the accounts file, the resumable upload. No tauri |
| Commands | `src-tauri/src/youtube.rs` | Threads, events, where the accounts file lives |
| Decisions | `src/youtube.js` | Which step the sheet shows, field limits, chapters from markers |
| Sheet | `src/youtube-ui.js`, `#youtube-sheet` | The DOM for those decisions |

The crate takes every address from `Endpoints`, so `tests/flow.rs` runs the real sign in and the real upload against a server on 127.0.0.1. The app crate adds nothing that can fail on its own except starting a thread.

## Sign in

Authorization code with PKCE over a loopback redirect, the flow Google documents for desktop apps.

```mermaid
sequenceDiagram
  participant Page
  participant Rust
  participant Browser
  participant Google
  Page->>Rust: youtube_connect
  Rust->>Rust: listen on 127.0.0.1:0, make verifier and state
  Rust->>Browser: open the consent URL
  Browser->>Google: sign in, choose channel
  Google->>Rust: redirect with code and state
  Rust->>Google: code + verifier for tokens
  Rust->>Google: channels.list mine=true
  Rust->>Page: youtube:connected (channel id and title only)
```

- One authorization is one channel. Google asks which channel or brand account on its own page, and `channels.list?mine=true` names the one that was chosen. Several channels are several entries, each with its own refresh token.
- `prompt=consent select_account` is what makes the second connection possible: without it Google reuses the first choice silently.
- The listener answers only a `GET /` whose `state` is the one it made. A favicon request or a foreign state gets a 404 and the wait goes on.
- Scopes are `youtube.upload` and `youtube.readonly`. The second exists only so the app can ask which channel it was given.

## What is stored

`youtube.json` in the app config directory, mode 0600: the OAuth client, the channels with their refresh tokens, and the default channel id. Access tokens are never written; one is made from the refresh token at the start of each upload and renewed five minutes before it expires.

The page never sees this file. Every command returns `accounts::View`: `configured`, `clientId`, `hasSecret`, and channels as `{id, title, isDefault}`.

## Upload

`videos.insert` with `uploadType=resumable`.

1. `POST` the metadata with the file's length. The answer's `Location` is the session.
2. `PUT` the file to the session in 8 MiB chunks (a multiple of 256 KiB, which Google requires) with `Content-Range`.
3. `308` carries `Range: bytes=0-N`; the next chunk starts at N + 1. `200` or `201` carries the video.

After no answer or a 500, 502, 503 or 504, the next request is not the same chunk again but an empty `PUT` with `Content-Range: bytes */total`. The chunk may have arrived even though its answer did not, and only the session knows. Five failures in a row end the upload; any byte of progress resets the count. A 401 renews the token and carries on.

The privacy is always sent. Left out, YouTube's default is public.

## Events

| Event | Payload |
|---|---|
| `youtube:connected` | `ok`, `cancelled`, `message`, `channelId`, `state` |
| `youtube:progress` | `sentBytes`, `totalBytes` |
| `youtube:done` | `ok`, `cancelled`, `message`, `videoId`, `privacy` |

`youtube_open` takes a name (`video`, `studio`, `credentials`) and an id, never a URL, so the page cannot hand the system an arbitrary address to open.

## The sheet

One overlay, one step at a time, decided by `youtubeLib.step`: `setup` until a channel exists, `waiting` while the browser is open, `form`, then `progress`. The form shows five rows; tags, the two declarations, the default channel and disconnect are folded under More. The default-channel box is hidden while there is only one channel.

To look at it without the app, serve `src/` and replace the `youtube*` methods on `window.api` with a stand-in; the controller is reachable as `globalThis.makevideoYoutube`.
