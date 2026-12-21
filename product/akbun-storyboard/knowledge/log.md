# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-22

* **Creation**: [Sheets are a separate page](decisions/2026-12-sheets-show-what-is-missing.md). Why empty cells are rows, and why their image key has no `ON DELETE`.

## 2026-12-21

* **Creation**: [The desktop app binary is the CLI](decisions/2026-12-desktop-app-is-the-cli.md), [One freeform board](decisions/2026-12-freeform-board.md).
* **Deletion**: One Rust binary serves the web UI, the CLI and the MCP server. The product is now a desktop app, which that decision ruled out.
* **Creation**: [Scene-relative keyframes](decisions/2026-12-scene-keyframes.md). Keep timed edits with their scene and preserve referenced artwork across backups.

## 2026-11-25

* **Update**: 번들의 OKF 0.2 스펙 사본을 지우고 저장소 루트의 `templates/okf-spec-0.3.md`를 참조하도록 바꾸고, 번들 index의 okf_version을 0.3으로 변경.

## 2026-11-15

* **Creation**: [Project zip bundles](decisions/2026-11-project-files-are-zip-bundles.md). Why projects move as one zip with images.
* **Creation**: One Rust binary, [one operation registry](decisions/2026-11-one-operation-registry.md), [skill JSON compatibility](decisions/2026-11-skill-json-compatibility.md), [images as files](decisions/2026-11-images-are-files-with-visible-size.md). Decisions behind the first version.
