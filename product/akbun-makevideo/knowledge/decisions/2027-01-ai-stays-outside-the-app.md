---
type: Decision
title: AI는 앱 밖에서 CLI와 MCP로 접근한다
description: 앱 안의 AI 패널, 음성 전사, 무음·군더더기 말 제거를 없애고 CLI와 MCP만 남긴 결정.
tags: [makevideo, ai, mcp, cli]
generated: { by: claude-code/claude-opus-5-6, at: 2027-01-02T00:00:00Z }
---

## 결정

- 앱 안의 대화, 편집 제안, 자막 생성, 무음 제거, 군더더기 말 제거와 그 설정을 없앤다.
- 편집 안내문은 `workspace/mcp/edit-guide.cjs` 하나로 두고 CLI의 guide와 MCP가 같이 쓴다.
- 원본 표본 프레임(`sample_asset`)과 `get_library`는 CLI와 MCP 메서드라 남긴다. `get_library`는 0.56까지 저장한 디자인을 읽기만 한다.
- 자막을 표로 고치는 목록은 AI와 무관해서 Captions 패널로 남긴다.
- 앱 데이터에 남은 예전 대화와 디자인 파일은 지우지 않는다.

## 이유

- 사용자가 이미 쓰는 AI 도구에서 편집기를 부르는 쪽이 더 잘 맞았다. 앱 안의 AI는 모델 선택, 로그인, 대화 저장을 한 번 더 만들어야 했다.
- 편집 명령의 허용 목록과 안내문이 앱용과 외부용으로 나뉘어 있어, 새 명령을 넣을 때마다 둘이 어긋날 수 있었다.
- 전사와 무음 구간은 앱 밖에서 구해 SRT와 `removeRanges`로 넣을 수 있다.
