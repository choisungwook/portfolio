---
type: Decision
title: A weekly job turns AWS Emulator changes into an update PR
description: A script finds what changed for the console since the baseline; Claude Code applies it and opens a PR for review.
tags: [aws-emulator, workflow, automation]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T15:00:00Z }
sources:
  - id: releases
    resource: https://github.com/aws/aws-emulator/releases
    title: AWS Emulator releases
---

## 결정

`scripts/emulator-changes.mjs` compares `emulator-baseline.json` with the emulator's releases and CLI reference. A weekly workflow hands its report to Claude Code, which edits, adds or deletes UI, updates the mock and tests, bumps the patch version with a release note, moves the baseline and opens one PR. Detection is plain code; only the judgment and the edit go to the agent.

## 이유

- The emulator releases several times a day and its notes are short fix slugs naming services[^releases]. Nearly every release touches a service the console uses, but most fixes change nothing in the console, so a person or an agent has to judge each one; a script alone cannot.
- Weekly, one PR at a time, keeps review load small; the next run starts from the merged baseline.
- The watched services are read from the service pages, so adding a page widens the watch without editing the script.
- A PR, not a push, because every change to master here goes through review, and each emulator catch-up becomes a patch release that names its emulator baseline ([release notes per version](2026-12-release-notes-per-version.md)).
