# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [One plain page, served by Tauri and by a node server](2026-12-tauri-plus-local-web.md) - Desktop app and local web app share src/; no framework, no build step, no Astro.
* [Cloudscape look in plain CSS, no AWS branding](2026-12-cloudscape-look-without-aws-brand.md) - Cloudscape is Apache-2.0, so its token values are used; no AWS logo or console name.
* [The page signs; the backends only forward to an IP or localhost](2026-12-signing-in-the-page.md) - SigV4 in lib.js; both backends trust only the emulator's per-run CA.
* [Sign-in picks which emulator keys sign, nothing more](2026-12-local-iam-sign-in.md) - Sign-in first: Root user (emulator keys) or an IAM user key from the same run.
* [A small mock emulator for tests and page work](2026-12-mock-emulator.md) - The real emulator needs Docker on macOS and Windows, so tests run against a stand-in.
* [Cover the emulator CLI options and the common services, not every API](2026-12-emulator-cli-coverage.md) - Twelve services, everything the CLI creates in them visible; -a off, 501 and other failures handled.
* [One release note file per version, plus the generated change list](2026-12-release-notes-per-version.md) - `release-notes/<version>.md` tops the release; PR list and compare diff appended.
* [A weekly job turns AWS Emulator changes into an update PR](2026-12-weekly-emulator-update.md) - Script detects changes since the baseline; Claude Code applies them in a PR.
* [Create and edit forms open as pages](2026-12-forms-as-pages.md) - ui.modal() renders a form page by default; `dialog: true` only for confirmations and one-time views.
* [The page picks the region; the backends only report the emulator's default](2026-12-region-in-the-page.md) - Region menu in localStorage; credentials() signs for it, backends unchanged.
