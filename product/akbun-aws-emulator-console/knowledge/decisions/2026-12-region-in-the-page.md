---
type: Decision
title: The page picks the region; the backends only report the emulator's default
description: Region switching lives in backend.js and localStorage so the node server and the Rust commands stay unchanged.
tags: [architecture, region]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T00:00:00Z }
---

## 결정

The top-bar region menu stores the choice in `localStorage` (`awsConsoleRegion`). `credentials()` in `backend.js` signs for that region, or for the region in `~/.aws/emulator/<port>/config` (returned by the backends as before) when nothing is chosen. Picking the emulator's default clears the key. Switching keeps the session.

## 이유

- AWS Emulator keeps regional services apart per region: with v1.0.1046 a queue made in `us-west-2` did not list while the console signed for `us-east-1`. Hands-on work and Terraform often use another region than the emulator's default, so a single fixed region hid their resources.
- The region is only part of the SigV4 scope, and signing already lives in the page ([signing in the page](2026-12-signing-in-the-page.md)). Choosing it there needs no change to `server.mjs` or the Rust core, so the two backends cannot drift.
- Editing the emulator's `config` was not an option: the emulator rewrites it on every start and the file belongs to the user's CLI setup.
- The keys are the same in every region, so there is no reason to sign out, which matches the AWS console.
