---
type: Decision
title: Extra search rows come from providers, which are commands that print JSON
description: providers.json lists commands whose JSON output becomes rows; VS Code projects are a built-in provider of the same shape.
tags: [providers, extensibility, vscode]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## 결정

앱 밖의 목록을 검색에 붙이는 방법은 provider 하나로 통일한다. provider는 `providers.json`에 적은 명령이고, `{ name, sub, open }` 배열을 JSON으로 출력하면 그 항목들이 앱과 함께 순위가 매겨진다. Enter를 누르면 `open`이 URL이면 등록된 앱으로, 경로면 기본 앱으로 연다. 런처가 열릴 때마다 모든 provider를 동시에 실행하고, 3초 안에 끝나지 않거나 실패한 provider는 행을 보여 주지 않는다.

VS Code Project Manager 확장의 프로젝트는 같은 항목 형태를 내는 내장 provider다. 확장이 저장한 `projects.json`을 읽고 `vscode://file/<경로>`로 연다.

## 이유

목록 소스는 사람마다 다르고 계속 늘어나서, 소스마다 Rust 코드를 추가하고 배포하는 방식으로는 따라갈 수 없다. 명령의 출력을 받는 방식이면 언어나 OS에 상관없이 사용자가 직접 소스를 붙일 수 있고, 앱은 실행과 표시만 책임지면 된다. 셸을 거치지 않고 인자 배열로 실행하는 이유는 따옴표와 이스케이프 규칙이 OS마다 다르기 때문이다.

열 때마다 실행하는 대신 결과를 캐시하지 않은 것은 목록이 바뀌어도 재시작 없이 바로 반영되게 하려는 것이다. 대신 앱 행이 provider를 기다리지 않도록 페이지는 provider 결과를 따로 받아서 나중에 끼워 넣는다.

VS Code만 내장으로 둔 이유는 `vscode://` scheme이 모든 VS Code 설치에 등록되어 있어서 `code` 명령의 PATH 설치 없이 세 OS에서 똑같이 열 수 있고, 처음 쓰는 사람도 설정 없이 바로 쓸 수 있기 때문이다.

아직 하지 않은 것은 두 가지다. 입력할 때마다 쿼리를 넘겨 받는 동적 provider는 키 입력마다 프로세스를 띄우는 비용 때문에 넣지 않았다. 확장의 `projectManager.projectsLocation` 설정으로 옮긴 목록도 아직 읽지 않는다.
