# akbun-aws-emulator-console: local console for AWS Emulator

- Branch: claude/aws-emulator-console-3765bf

## 실행 계획

- [x] 1. Research AWS Emulator (127.0.0.1:9297 HTTPS, per-run CA and SigV4 keys under ~/.aws/emulator/<port>/) and Cloudscape license (Apache-2.0)
- [x] 2. Page: lib.js (SigV4, protocols), backend.js, app shell, services (S3, DynamoDB, SQS, Lambda, IAM), sign-in
- [x] 3. server.mjs (web) and src-tauri (desktop) proxies reading the emulator CA and credentials
- [x] 4. Tests (node --test, cargo test -p core)
- [x] 5. Release workflow + product-versions.json + updater key
- [x] 6. README, wiki, knowledge, three indexes
- [x] 7. Verify in browser against a mock emulator
- [x] 8. Settings gear (host, port), sign-in first, no images or badges
- [x] 9. Emulator CLI coverage: -a off, 501 NotImplemented; EC2 (+ELB), SNS, Secrets Manager, SSM, Logs, IAM groups/policies
- [x] 10. Services grouped by category in search and home; side nav only on a service, with sections
- [x] 11. workspace/release-notes/<version>.md + workflow body (notes, install, PR list, compare diff) + test
- [x] 12. AWS menu category rules, OS fonts only
- [x] 13. Weekly emulator update: baseline, scripts/emulator-changes.mjs, verify workflow with claude-code-action
- [x] 14. Split panel with tabs for a selected resource (EC2, IAM roles/groups/policies, SNS subscriptions)
- [x] 15. Edit buttons and edit screens for every editable resource, mock support, browser check
- [x] 16. CLI parity and errors: paginate every list, VPC + EC2 snapshots/EIPs/launch templates, Lambda triggers/versions/aliases, SQS DLQ, IAM inline policies, guarded handlers, failure page, auth retry

## 다음 세션이 알아야 할 것

- Product name stays akbun-aws-emulator-console (user decision 2026-12-04); UI brand is akbun Sandbox Console.
- A hook blocks Bash commands containing the GitHub release CLI text; edit the release workflow with the Edit tool.

- Not yet run against the real emulator. Docker daemon was not running; real-emulator check needs user OK (docker build downloads the RPM).
- The weekly update job needs repo secret CLAUDE_CODE_OAUTH_TOKEN (user registers it).
- TAURI_SIGNING_PRIVATE_KEY_AWSEMULATORCONSOLE is registered (2026-12-04). The key has no password, so the _PASSWORD secret is not needed.
- The emulator implements every AWS API model (fidelity manifest lists hundreds of services). New services beyond the 11 need the user's choice of scope.
