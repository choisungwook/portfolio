# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-05

* **Creation**: [region in the page](decisions/2026-12-region-in-the-page.md) — top-bar region menu; regional resources made outside the default region now show.

## 2026-12-04

* **Creation**: [forms as pages](decisions/2026-12-forms-as-pages.md) — create and edit forms open as pages; dialogs only for confirmations.
* **Update**: [emulator CLI coverage](decisions/2026-12-emulator-cli-coverage.md) — RDS added (twelve services); service support is read from the emulator repository, not assumed.
* **Update**: [emulator CLI coverage](decisions/2026-12-emulator-cli-coverage.md) — VPC added; every list paginates, deletes clean dependents, failures are reported instead of lost.
* **Creation**: [weekly emulator update](decisions/2026-12-weekly-emulator-update.md) — baseline file, change script and a weekly Claude Code PR.
* **Update**: [Cloudscape look](decisions/2026-12-cloudscape-look-without-aws-brand.md) — no named font and no font file; system-ui and ui-monospace only.
* **Creation**: [emulator CLI coverage](decisions/2026-12-emulator-cli-coverage.md), [release notes per version](decisions/2026-12-release-notes-per-version.md) — ten services, -a off and 501 handling; per-version notes with the emulator baseline and the generated diff.
* **Update**: [local IAM sign-in](decisions/2026-12-local-iam-sign-in.md), [signing in the page](decisions/2026-12-signing-in-the-page.md), [Cloudscape look](decisions/2026-12-cloudscape-look-without-aws-brand.md) — sign-in comes first, the gear sets the emulator host (IP or localhost) and port, and the text badges are gone.
* **Update**: [Cloudscape look](decisions/2026-12-cloudscape-look-without-aws-brand.md) — AWS service icons replaced by text badges, then every image removed from the page; brand is akbun Sandbox Console, described as an unofficial local console for AWS Emulator.
* **Creation**: [plain page for both apps](decisions/2026-12-tauri-plus-local-web.md), [Cloudscape look](decisions/2026-12-cloudscape-look-without-aws-brand.md), [signing in the page](decisions/2026-12-signing-in-the-page.md), [local IAM sign-in](decisions/2026-12-local-iam-sign-in.md), [mock emulator](decisions/2026-12-mock-emulator.md). The first decisions of the product.
