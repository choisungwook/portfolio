# Knowledge 규칙

`knowledge/`는 작업한 workspace 안에 두는 지식 번들이다. 코드와 git history가 기록하지 못한 결정의 이유를 담는다. 루트에는 두지 않는다.

## 읽는 시점

이미 있는 workspace를 고치기 전에 그 workspace의 `knowledge/index.md`를 읽는다. `wiki/`나 `adr/`가 있으면 그 index도 읽는다. 읽지 않으면 이미 버려진 방법을 다시 고른다.

- index에서 이번 작업에 걸리는 concept가 있으면 그 파일까지 읽는다. 한 줄 제목만으로 판단하지 않는다.
- 걸리는 concept가 없으면 index만 읽고 넘어간다. 번들 전체를 읽지 않는다.
- 읽은 내용이 지금 아는 사실과 어긋나면 그 concept를 고치거나 지운다. 서로 다른 두 기록을 남기지 않는다.

## 기록 시점

PR을 만들기 직전에 이번 작업에서 남길 지식이 있는지 검토하고, 있으면 같은 commit에 포함한다. concept를 추가, 수정, 삭제할 때는 먼저 [knowledge-writing.md](../rule-details/knowledge-writing.md)를 읽는다. 대상과 형식, 함께 갱신할 파일이 거기에 있다.
