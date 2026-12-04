---
type: Decision
title: Window moves use each OS's own mechanism, with the geometry shared
description: AppleScript on macOS, SetWindowPos on Windows, wmctrl on Linux X11; the rectangle math is one tested function.
tags: [window, macos, windows, linux]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## Decision

Left, Right, Top and Bottom Half, Maximize and Center compute a rectangle from the monitor's work area in the core crate. Moving the window is per OS: `osascript` with System Events on macOS, `SetWindowPos` on the window recorded before the launcher showed on Windows, `wmctrl` on Linux. Center is two thirds of the work area so it never needs the window's current size.

## Reason

There is no cross-platform API for moving another app's window. On macOS the Accessibility API through AppleScript needs no new crate, and the permission prompt is the same one any window manager needs. On Windows the launcher itself is the foreground window once it shows, so the previous one must be captured first. Wayland forbids moving other apps' windows, so Linux support is limited to X11 and says so in the error.
