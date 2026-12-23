---
type: Decision
title: Run the page on the design system
description: Colours, light and limits live in one JSON file that the page imports, and a test ties every rule to code.
tags: [design-system, testing]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T05:37:55Z }
---

# Run the page on the design system

## 결정

`workspace/src/design/` holds the look as rules in plain language, JSON and JSONL. `tokens.json` is not a copy of the values in the code. It is where the code gets them. A test fails when a rule names a token or function that no longer exists, or when a part breaks a rule.

Rules say how they are checked. What a machine cannot see is marked `eye` and is judged by two people or agents who do not know which picture is new.

The numbers of a finished picture are compared with a record per place, not with one range for all places.

## 이유

- A style guide beside the code is out of date after the first change. If the page runs on it, it cannot be.
- One rule per line lets an AI agent read only the area it needs.
- One range for all places had to be wide enough for a sunny bridge and a shaded street. It then missed clear changes, such as a stronger contrast. A record per place notices them.
