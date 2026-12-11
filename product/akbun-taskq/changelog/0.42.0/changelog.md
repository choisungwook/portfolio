# akbun-taskq 0.42.0

## Added

- bot마다 메모리 디렉터리가 생겼다. `index.md`는 매 turn 시작에 함께 보내고, `notes/`와 `progress/`는 이름만 알려 주고 필요할 때 bot이 `memory_read`로 읽는다. 기존 메모는 `index.md`로 옮겨진다.
- 메모리 창이 파일 목록, 편집, 변경 이력(누가 언제 고쳤는지), 파일 삭제, 읽기 전용 사본 폴더(`TASKQ_HOME/team/<bot>/memory/`) 열기를 보여 준다. bot이 그새 고친 파일은 덮어쓰지 않고 거절한다.
- bot은 turn 시작에 자기가 사용자에게 마지막으로 보낸 메시지 5개를 보고, 같은 말을 되풀이하지 않는다.
- `bots.turnTimeoutMin`(기본 60분): 그보다 오래 도는 turn은 멈추고 실패로 센다.
- 같은 데이터 폴더에는 `taskq run`이 하나만 뜬다. 포트를 바꿔 두 번째를 띄우면 시작하지 않고 끝난다.

- "Bot 흐름" 화면: 메시지 inbox, hub, bot turn과 bot끼리 주고받은 메시지를 실시간으로 보여 준다. 보류된 메시지를 다시 시도하고, turn을 멈추고, 전체 bot을 멈추거나 다시 켤 수 있다.

## Changed

- task를 실행하는 세션은 prompt에서 이번 실행의 한도(모델 turn 수, 사용 금액)와 시작 시각을 본다. 한도를 모른 채 일찍 멈추거나 끝낼 수 없는 작업을 시작하지 않게 하려는 변경이다.
- task 세션과 bot은 파일이 없거나 credential이 동작하지 않거나 도구가 오류 없이 실패하면 우회하지 않고 보고한다. task는 alerts로, bot은 taskq에게 보낸다.
- bot의 turn prompt가 현재 시각으로 시작하고, standing orders에 turn 한 번의 모델 turn 한도(`bots.turnMaxTurns`)가 적힌다.
- orchestrator(taskq)는 모든 요청을 task로 나누지 않는다. 다른 bot의 설명에 맞고 task로 뺄 만한 일만 넘기고 작은 일은 직접 한다. 새로 설치할 때 만들어지는 taskq bot에만 적용되고, 이미 있는 taskq bot의 지시문은 그대로다.

## Fixed

- bot 설정 창에서 bot을 삭제해도 창이 닫히지 않던 문제를 고쳤다. 본문 없는 성공 응답(204)을 UI가 실패로 처리해서 생긴 문제이고, 같은 원인으로 MCP 서버 삭제 후 목록이 다시 읽히지 않던 문제도 함께 고쳐졌다.

## SDK

변화 없음.
