---
type: Decision
title: Tauri and Rust for macOS, Windows and Linux
description: One codebase ships to all three platforms; Swift was ruled out because it closes Windows and Linux.
tags: [stack, tauri, cross-platform]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-03T00:00:00Z }
---

## Decision

The launcher is a Tauri 2 app with a plain JavaScript page and a Rust backend, released for macOS (arm64) and Windows (x64, NSIS). Linux runs the same code built from source; no Linux release is published, by the user's choice of release artifacts.

## Reason

The goal is the same keyboard launcher on every OS, so Swift, which would reach only macOS, was out. Electron was the other candidate because it carries one engine everywhere, but the launcher runs all day in the background and its page is one input and one list, so there is little layout that can differ between WebKit, WebView2 and WebKitGTK, while the installer and memory cost of Electron would be paid every hour. The price is that the page has to be looked at on each platform's webview after a UI change.
