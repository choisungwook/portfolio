---
type: Decision
title: Apps are rescanned on every show, and opened by path only
description: .app bundles, Start Menu .lnk files and .desktop entries are scanned each time the window opens; the page passes a path, never a command line.
tags: [apps, security, linux]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-03T00:00:00Z }
---

## Decision

Each time the launcher opens, Rust scans the platform's app directories and returns name and path. Opening takes only that path: macOS and Windows hand it to the system opener; Linux re-reads the .desktop file, strips the field codes from Exec and runs it with `sh -c "<exec> &"`.

## Reason

A scan of a few hundred entries takes milliseconds, so there is no index to keep fresh and an app installed a minute ago is already there. Passing only a path means the page cannot ask Rust to run an arbitrary command. The trailing `&` lets sh exit at once so the launched app is reparented to init and the launcher leaves no zombie processes. The scanners live in the tauri-free core crate, so the Linux pull request job tests all three.
