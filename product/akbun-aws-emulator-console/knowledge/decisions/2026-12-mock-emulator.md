---
type: Decision
title: A small mock emulator for tests and page work
description: test/mock-emulator.mjs stands in for AWS Emulator because the real one needs Docker and a local image build on macOS and Windows.
tags: [testing]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T07:00:00Z }
---

## 결정

`test/mock-emulator.mjs` serves HTTPS with its own CA and leaf certificate, writes `ca.pem`, `emulator_credentials` and `config` like the emulator, and answers only the operations the console calls, from memory. Node tests run server.mjs against it, and `.claude/launch.json` starts it with the web app for browser checks.

## 이유

- The emulator has no macOS or Windows binary. It runs in Docker from an image built locally, and building from source needs about 100 GB, so CI and quick page work cannot depend on it.
- The mock reproduces what the console's backends depend on: the file layout, a per-run CA, and key checks. It issues a CA plus a leaf because rustls rejects a self-signed CA served as the leaf, and the real emulator works the same way.
- It does not verify signatures or model AWS behavior. Fidelity is checked against the real emulator, not the mock.
