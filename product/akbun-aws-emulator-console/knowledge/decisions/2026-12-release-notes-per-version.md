---
type: Decision
title: One release note file per version, plus the generated change list
description: workspace/release-notes/<version>.md is written by hand and tops the GitHub release; the PR list and compare diff are appended by the workflow.
tags: [release, workflow]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T13:00:00Z }
sources:
  - id: script
    resource: ../../../../.github/scripts/release-notes.sh
    title: Product-scoped PR list and compare link
---

## 결정

Each version has `workspace/release-notes/<version>.md`: what changed for a user and which AWS Emulator release it was checked against. The publish job writes the GitHub release body as that file, the install steps, then the output of `release-notes.sh`: PRs that touched this product since the previous `akbun-aws-emulator-console-v*` tag and a compare link with the code diff[^script]. A test fails when the current version has no file.

## 이유

- The generated list says which PRs went in but not what a user sees; the hand-written file says that, and stays in the repository next to the code.
- GitHub's own generated notes list every product in this monorepo, so the product-scoped script is used for the diff part.
- The emulator changes daily, so pinning the emulator release in each note keeps the notes true when the emulator moves on.
