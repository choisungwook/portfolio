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
