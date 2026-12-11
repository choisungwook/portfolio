# akbun-taskq 0.42.0 학습 노트

Anthropic 블로그의 "Unhobbling agent harnesses"(2026-12-08)를 기준으로 taskq가 모델에게 주는 prompt를 점검했다. 그 글은 이전 모델의 약점을 메우던 구조가 지금 모델에게는 제약이 된다고 보고, 검증 의식, 단계마다의 리뷰, 사고 강제, booster(IMPORTANT, MUST), 의무 위임은 덜고, 모델이 계획에 쓸 시간·토큰 한도는 보여 주라고 권한다.

점검 결과 taskq에는 덜어 낼 것이 적었다. prompt에 booster나 "다시 확인하라" 같은 문구가 없었고, code task 뒤의 security_review는 완료된 결과를 한 번 보는 검사라 글이 권하는 형태였다. 대신 두 가지가 비어 있었다.

첫째는 한도 신호다. task worker는 SDK `Options.maxTurns`와 `maxBudgetUsd`로 실행을 끊지만, 모델은 그 값을 몰랐다. `src/worker/prompt.ts`의 `buildPrompt`가 세 번째 인자 `RunLimits`를 받아 한도와 시작 시각을 적고, `src/agents/claude/worker.ts`가 `buildOptions`가 만든 값을 그대로 넘긴다. prompt와 SDK가 같은 값에서 나오므로 둘이 어긋나지 않는다. bot은 `systemFor`가 `config.bots.turnMaxTurns`를 적고, `promptFor`가 turn마다 `Now:`를 맨 앞에 둔다. 메시지에는 `at`이 있었지만 지금 시각이 없어 `deliver_at`을 계산할 기준이 없었다.

둘째는 무인 실행의 문제 보고 경로다. task 세션은 결과의 `alerts`가 이미 `worker_flag` alert로 이어지므로 새 도구를 만들지 않고 prompt에서 그 용도를 밝혔다. bot은 taskq에게 `send_message`로 보낸다.

orchestrator의 "요청을 task로 나눠 맞는 bot에게 준다"는 문구는 의무 위임이라 "task로 뺄 만한 일만 넘기고 작은 일은 직접 한다"로 바꿨다. orchestrator 지시문은 `seedAgents`가 처음 한 번만 DB에 넣으므로 기존 설치본의 taskq bot은 바뀌지 않는다. goal 문구는 `systemFor`에 있어 모든 설치본에 적용된다.

`turn safety`의 retry 한도("같은 문제가 세 번 실패하면 멈춘다")와 사용자 승인 규칙은 글도 남기라고 하는 backstop이라 그대로 두었다.

## bot 삭제 후 남던 설정 창

`DELETE /bots/:name`은 204를 돌려주고, `ui/js/core/api.js`의 `request()`는 본문이 없으면 `null`을 돌려준다. `mutate()`는 그 값을 그대로 반환했고 호출부는 `if (await mutate(...))`로 성공을 판단하므로, 삭제는 성공했는데 `dialog.close()`가 실행되지 않았다. 실패일 때 `mutate()`가 `undefined`를 돌려주는 약속은 그대로 두고, 성공한 결과가 `null`이면 `true`를 돌려주도록 `mutate()` 한 곳만 고쳤다. 204를 돌려주는 route(`/bots/:name`, `/bot-mcp-servers/:name`, `/bot-skills`·`/bot-plugins`, `/access-skills`)의 호출부가 모두 같은 판단을 쓰기 때문에 호출부마다 고치지 않았다.

`wiki/architecture.svg`는 process 안의 모듈, client, process 밖의 provider·계정·저장소를 한 장에 그린 그림이고 `wiki/architecture.md`의 Process layout에서 연다.

## always-on agents 글과 bot 구조

"Building always-on agents"(2026-11-13)는 상시 agent를 handler(이벤트를 inbox에 기록), worker(inbox를 읽어 run 시작), run(한 번의 작업), timer, memory, outbox로 나눈다. taskq의 bot은 이미 이 모양이었다. `team_messages`가 inbox이고 `deliver_at`이 follow-up timer이며, hub가 worker, bot turn이 run이다. `startTurn`이 transaction 안에서 bot당 열린 turn 하나를 보장하고, 실행 중 도착한 메시지를 같은 turn에 합치며(`joinTurn`), 실패한 turn의 메시지는 다시 시도하되 이미 무언가를 쓴 turn은 반복하지 않는다. 그래서 이번에는 빠진 세 가지만 채웠다.

```mermaid
flowchart LR
  user[user / bots] -->|send_message| inbox[(team_messages)]
  inbox --> hub[hub: one turn per bot]
  hub -->|startTurn| turn[turn = run]
  memory[(team_memory_files)] -->|index.md, file list, told user| turn
  turn -->|memory_write| memory
  memory -. mirror .-> folder[TASKQ_HOME/team/bot/memory]
  lease[(meta.instance_lease)] -. one process .-> hub
```

첫째는 메모리 디렉터리다. `src/db/memory-files.ts`가 경로 검사, revision 검사, 이력을 맡고, `src/team/memory.ts`가 사본 쓰기와 turn 시작용 `memoryView`를 만든다. `systemFor`는 view를 일곱 번째 인자로 받으므로, 기존 테스트처럼 인자를 6개만 넘기면 빈 메모리로 동작한다. 사용자용 API는 `routes-bots.ts`가 300줄을 넘어 `routes-memory.ts`로 나눴다. 마이그레이션 014는 기존 메모를 `index.md` revision 1로 옮기고 옛 칸을 비운다. `toAgent`가 그 칸을 빼서, 남은 빈 값이 API에 노출되지 않는다.

둘째는 worker를 하나로 유지하는 lease다. `src/db/instance.ts`의 lease는 pid와 만료 시각을 `meta`에 적는다. `process.kill(pid, 0)`으로 살아 있는지 보므로, 강제 종료 뒤 90초를 기다리지 않고 바로 다시 시작할 수 있다. 갱신이 실패하면(다른 프로세스가 넘겨받음) 스스로 끝난다.

셋째는 turn watchdog이다. hub의 `stopOverdue`는 매 tick 시작 시각이 오래된 turn을 abort하고 `timedOut`에 표시한다. `finish`는 그 turn을 interrupted가 아니라 failed로 기록해 시도 횟수에 넣는다. loop는 가장 이른 마감 시각에 깨어난다(`untilOverdue`).

## Bot 흐름 화면

bot 구조를 그림으로 그리고 나니 지금 이 순간의 상태도 같은 모양으로 보고 싶어졌다. 새 테이블은 만들지 않았다. `src/team/flow.ts`의 `flowSnapshot`이 이미 있는 `team_messages`, `team_turns`, `team_turn_steps`, `meta`와 hub가 메모리에 들고 있는 turn(`TeamHub.status()`)을 한 번에 읽는다. 메시지 상태는 `failed_at`, `read_at`, `deliver_at`, turn의 `ended_at` 순서로 보는 SQL `CASE` 하나로 정해서, 한 메시지가 두 상태에 동시에 세어지지 않는다.

실시간 갱신은 기존 `/events/stream`과 같은 SSE를 따로 하나 열었다. 이벤트 로그는 task 이벤트만 담아서 bot 메시지 변화가 없기 때문이다. stream은 `teamChanged`를 기다렸다가 snapshot을 다시 만들고, 직전에 보낸 것과 다를 때만 보낸다. turn이 도는 동안에는 도구 호출 기록이 아무도 깨우지 않으므로 2초마다 다시 읽는다. route는 `/bots/:name`보다 먼저 등록해야 `flow`가 bot 이름으로 해석되지 않는다.

보류 메시지 다시 시도(`retrySetAside`)는 `failed_at`만 지우면 `attempts`가 이미 한도라 다음 실패에서 바로 다시 보류된다. 그래서 `attempts`도 0으로 되돌린다.
