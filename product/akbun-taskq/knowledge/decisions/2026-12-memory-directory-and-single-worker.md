---
type: Decision
title: Bot memory is a per-bot file directory in SQLite, and one taskq process owns a data folder
description: index.md is loaded every turn and notes/ and progress/ on demand, with revisions and a read-only mirror; a lease keeps a second taskq off the same database and a watchdog stops hung turns.
tags: [bots, memory, concurrency, reliability]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T00:00:00Z }
sources:
  - id: always-on
    resource: https://claude.com/ko/resources/articles/building-always-on-agents
    title: Building always-on agents (Anthropic, 2026-11-13)
---

## 결정

- bot 메모리는 `team_agents.memory` 한 칸에서 bot별 파일 디렉터리(`team_memory_files`)로 바꾼다. 경로는 `index.md`, `notes/<name>.md`, `progress/<name>.md` 세 종류만 허용한다.
- turn을 시작할 때 `index.md` 전체, 나머지 파일의 이름과 첫 줄, bot이 사용자에게 마지막으로 보낸 메시지 5개를 standing orders에 넣는다. 나머지 파일은 bot이 `memory_read`로 읽는다.
- 모든 변경은 `team_memory_revisions`에 작성자와 함께 남긴다. 쓰기는 `base_revision`을 받아 사용자와 bot이 같은 파일을 동시에 고칠 때 덮어쓰지 않는다.
- 원본은 SQLite이고 `TASKQ_HOME/team/<bot>/memory/`는 읽기 전용 사본이다. 사본을 고쳐도 반영하지 않는다.
- `taskq run`은 시작할 때 `meta.instance_lease`를 잡고 30초마다 갱신한다. 살아 있는 다른 프로세스가 lease를 가지고 있으면 시작하지 않는다.
- `bots.turnTimeoutMin`(기본 60분)을 넘긴 turn은 hub가 중단하고 실패로 센다.

## 이유

- 글은 memory를 매 run 시작에 읽는 파일(instructions, index, 보고한 내용)과 필요할 때 읽는 파일(notes, progress)로 나누라고 권한다[^always-on]. 한 칸짜리 메모는 전부 매 turn 보내야 해서, 쌓일수록 모든 turn의 context가 커졌다.
- `instructions.md`는 따로 만들지 않았다. bot 설정의 instructions가 이미 매 turn 보내지고 사용자가 편집한다. 같은 내용을 두 곳에 두면 어느 쪽이 맞는지 판단할 기준이 없다.
- `reported.md`도 파일로 두지 않았다. 사용자에게 보낸 메시지는 `team_messages`에 이미 있어 hub가 꺼내면 된다. bot이 파일을 갱신하는 방식은 빠뜨리면 틀린 기록이 남는다.
- 파일 시스템이 아니라 SQLite에 둔 것은 [storage-sqlite](2026-11-storage-sqlite.md)와 같은 이유다. WAL transaction 하나로 revision 검사와 기록이 묶이고, bot 세션이 파일을 직접 고쳐 원본이 어긋나는 일이 없다. 사용자가 폴더로 보고 싶어 해서 wiki처럼 사본을 둔다.
- 병렬로 도는 bot끼리 context가 섞이지 않는 것은 세 곳에서 보장한다. 세션은 bot마다 따로 resume하고, 메모리 쿼리는 모두 bot 이름을 조건으로 걸고, 공유하는 wiki는 revision 검사를 거친다. bot당 열린 turn 하나는 `startTurn`의 transaction이 이미 보장한다.
- 글은 inbox마다 worker를 하나만 두라고 한다[^always-on]. hub와 runner는 시작할 때 열린 turn과 run을 모두 stale로 회수하므로, 같은 DB에 두 번째 taskq가 뜨면 첫 번째의 작업을 빼앗고 같은 메시지를 두 번 처리한다. 포트 충돌은 포트를 바꾸면 피해 가므로 DB 수준의 lease가 필요했다. pid가 없으면 lease가 만료되기 전이라도 넘겨받아, 강제 종료 뒤 바로 다시 시작할 수 있게 했다.
- 응답하지 않는 turn은 재시작 전까지 bot과 turn 슬롯을 붙잡았다. 실패로 세면 기존 재시도와 set-aside 규칙이 그대로 적용된다.
- 글의 event 중복 제거(source id)와 outbox는 들이지 않았다. taskq의 event는 사용자와 bot의 메시지뿐이라 외부 webhook이 없고, 전달은 `send_message`가 바로 기록한다.
