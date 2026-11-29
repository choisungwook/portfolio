---
type: Decision
title: CLI와 MCP는 앱 없이 deck crate와 페이지 렌더러를 직접 씀
description: makepresentation-cli(Rust)가 pptx를 읽고 쓰고, stdio MCP 서버는 그 CLI와 src/editor.js 렌더러를 감싼다.
tags: [mcp, cli, agent, rust]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-29T07:30:00Z }
---

## 결정

- `makepresentation-deck` crate에 `makepresentation-cli` 바이너리를 둠. 명령은 `summary`, `read`, `write`, `animate`이고 결과는 JSON.
- `workspace/mcp/server.mjs`는 의존성 없는 stdio JSON-RPC 서버. 도구는 `deck_summary`, `write_deck`, `set_animation`, `render_slide`.
- `render_slide`는 앱의 `src/editor.js`로 SVG를 만들고, macOS에서는 Quick Look(`qlmanage`)으로 PNG를 만든 뒤 `sips`로 슬라이드 비율로 잘라 이미지로 돌려줌. 다른 OS에서는 SVG 텍스트를 돌려줌. `build`로 클릭 단계별 화면을 볼 수 있음.

## 이유

- 앱은 문서마다 프로세스와 프로필을 따로 두는 구조라 실행 중인 창에 붙는 소켓 방식은 어느 창에 붙을지부터 정해야 함. 상태가 pptx 파일 하나이므로 파일을 직접 다루면 앱이 꺼져 있어도 되고 테스트가 단순함.
- pptx 읽기·쓰기는 앱과 같은 Rust 코드, 그림은 앱과 같은 JS 렌더러를 쓰므로 CLI 결과와 앱 화면이 갈라지지 않음.
- deck crate는 Tauri에 의존하지 않아 PR 작업에서 CLI를 빌드하고 MCP 테스트까지 돌릴 수 있음.
