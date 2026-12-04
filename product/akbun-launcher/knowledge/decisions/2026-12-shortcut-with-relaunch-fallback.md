---
type: Decision
title: Global shortcut, with running the binary again as the fallback
description: Cmd+Space on macOS and Alt+Space elsewhere; a second launch toggles the window when the shortcut cannot be registered.
tags: [shortcut, single-instance, wayland]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-03T00:00:00Z }
---

## Decision

The shortcut comes from settings.json, defaulting to Cmd+Space on macOS and Alt+Space on Windows and Linux. A failed registration is logged and ignored. The single-instance plugin turns every later launch of the binary into a toggle of the running window.

## Reason

Cmd+Space is what the user's hands already do on macOS, but Spotlight owns it until it is switched off in System Settings, and no API can take it over. On Wayland no app can grab a global key at all, and on some Linux desktops Alt+Space opens the window menu. In all of those cases the desktop's own shortcut settings can run a command, and the relaunch toggle makes that command the launcher. This covers every failure with one mechanism instead of one workaround per desktop.
