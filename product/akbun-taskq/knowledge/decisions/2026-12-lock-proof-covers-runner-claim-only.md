---
type: Decision
title: The lock_key proof and model test cover the runner's claim, not a bot's start
description: spec/claim_lock.py and the model-based test check claimTask; startBotTask has no lock_key condition and is outside both.
tags: [verification, lock, z3]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-10T00:00:00Z }
sources:
  - id: proof
    resource: ../../workspace/spec/claim_lock.py
    title: Z3 proof that lock_key exclusivity is inductive
  - id: model-test
    resource: ../../workspace/test/property-claim-model.test.ts
    title: Model-based test against the SQLite functions
---

## 결정

"Tasks sharing a lock_key never overlap" is proved with Z3 and checked by a model-based test only for the queue path: `claimTask`, `releaseTask`, `retryTask` and the needs_auth to ready move. A bot starting its own task (`startBotTask` in `src/team/bot-work.ts`) is not in the model.

Task status as a whole is not given a transition table. The formal step uses Z3 from PyPI instead of TLA+.

## 이유

`startBotTask` moves ready to running with the dependency condition but without the lock_key condition `claimTask` has. Whether a bot is meant to ignore lock_key was not decided in this work, so the proof states only what the code guarantees today. If bots should respect lock_key, add the condition to that UPDATE and add the step to both the proof and the model; with the step added as it is now, the proof finds a counterexample.

Recording every status change during the full test suite showed 30 distinct moves, including ones a user makes by hand (run now from done, a board move). A strict table would have to encode product rules that were never written down, and a wrong table breaks an installed app at run time.

TLC needs tla2tools.jar from a GitHub release, which a Claude cloud session cannot download. z3-solver installs from PyPI in a local shell, a cloud session and CI alike, so the same step runs in all three.
