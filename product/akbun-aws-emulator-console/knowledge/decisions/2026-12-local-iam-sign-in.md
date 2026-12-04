---
type: Decision
title: Sign-in picks which emulator keys sign, nothing more
description: Sign-in comes first; Root user signs with the emulator's own keys, IAM user with a key created in the emulator.
tags: [iam, auth]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T11:00:00Z }
sources:
  - id: security
    resource: https://docs.aws.amazon.com/emulator/latest/userguide/security.html
    title: Security in AWS Emulator
---

## 결정

The console starts at `#/signin`, as the AWS console does. "Root user" signs with the emulator identity read from its credentials file; "IAM user" signs with an access key created in the same emulator run. Which emulator to reach (host and port) sits in Settings behind the gear, and changing it signs out; IAM > user > Create access key offers "Sign in as this user" directly. The session sits in `sessionStorage`; emulator-mode keys are never stored.

## 이유

- The tool is local only, so the sign-in page protects nothing; it is there to mirror the console's flow and to choose the identity. It exists because the emulator accepts keys created through its own IAM and STS, which makes "act as this user" a real thing to test.
- The emulator never denies a request signed with its own key and does not enforce IAM like AWS[^security]. The page says so: switching identity changes who calls, not what is allowed.
- `sessionStorage` ends with the window and never leaves the machine; the emulator's keys change every run anyway.
