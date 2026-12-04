---
type: Decision
title: Cover the emulator CLI options and the common services, not every API
description: The emulator implements every AWS API model, so the console picks the services people try first, shows everything the CLI creates in them, and handles -a off, 501 and other failures explicitly.
tags: [aws-emulator, scope]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T17:30:00Z }
sources:
  - id: cli
    resource: https://docs.aws.amazon.com/emulator/latest/userguide/cli-reference.html
    title: AWS Emulator CLI reference
  - id: fidelity
    resource: https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html
    title: AWS Emulator fidelity
  - id: releases
    resource: https://github.com/aws/aws-emulator/releases
    title: AWS Emulator releases (v1.0.1046 on 2026-12-04)
---

## 결정

The console covers twelve services: EC2 (with load balancers and target groups, as the console's EC2 menu does), VPC, Lambda, S3, DynamoDB, RDS, SQS, SNS, CloudWatch Logs, Systems Manager Parameter Store, Secrets Manager and IAM. Every CLI option has a place: `-b`/`-p` are the gear's host and port, `-a off` is detected from a CA without a credentials file, and a 501 `NotImplemented` reply says a newer emulator release may add the operation.

Inside a covered service, anything the AWS CLI can create must be listed and operable, because people mix the CLI and the console against one emulator:

- Every list follows its pagination token (`consoleBackend.paged`). A page that stops at the first page hides CLI-created resources.
- A row that disappears between the list and its describe call (deleted from the CLI) is skipped, not fatal.
- Deletes remove dependents first when AWS refuses otherwise (IAM DeleteConflict, an attached internet gateway), as the console does.
- Failures never vanish: button and menu handlers report to the flashbar, a page that cannot load says whether the resource is gone, access is denied or the operation is not implemented, and stale root keys after an emulator restart are re-read once.

## 이유

- The emulator documents no service list; it follows the AWS API models and answers 501 for what it lacks[^fidelity]. Its fidelity manifest names hundreds of services, so a page per service is not reachable; the scope is the services a local sandbox is usually used for.
- Whether a service is there is read from the emulator repository, not assumed: a `services/service-com-amazonaws-<service>-*` crate, its tests, and `OPERATIONS.md` minus the files still marked `SCAFFOLDED`. RDS was first left out on an unchecked assumption; the crate implements every instance, cluster, snapshot, subnet group and parameter group call the page uses, so it was added.
- The CLI has options only, no subcommands, and no admin route besides health[^cli]. Reset and persistence do not exist, so the console offers neither.
- Release notes are fix bullets[^releases], so each console release names the emulator release it was checked against ([release notes per version](2026-12-release-notes-per-version.md)).
