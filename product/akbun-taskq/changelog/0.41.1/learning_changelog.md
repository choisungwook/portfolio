# akbun-taskq 0.41.1 학습 노트

이번 버전은 `src/`를 고치지 않고 검증 수단만 더했다. 기존 테스트는 손으로 고른 예시였기 때문에, 예시를 고른 사람이 떠올리지 못한 입력과 순서는 확인하지 못했다. 그 빈자리를 종류가 다른 네 가지 검사로 채웠다.

`test/property-input.test.ts`는 fast-check가 만든 입력으로 `mask()`와 `parseTaskInput()`의 성질을 확인한다. 형태가 알려진 비밀 값은 문장 어디에 있어도 출력에 남지 않아야 하고, 어떤 JSON 값을 넣어도 parser는 예외 없이 수락이나 거부를 돌려줘야 한다.

`test/property-claim-model.test.ts`는 add, claim, release, retry, resume 명령을 무작위 순서로 실제 SQLite 함수와 메모리 안의 작은 모델에 함께 적용하고, 명령마다 두 결과가 같은지와 같은 `lock_key`에 active task가 둘이 되지 않는지를 본다. 실패하면 fast-check가 seed와 줄인 명령 열을 출력하므로 같은 순서를 다시 재생할 수 있다.

`spec/claim_lock.py`는 같은 불변식을 Z3로 증명한다. 테스트는 생성한 명령 열 60개만 보지만, 증명은 task 수와 순서에 제한 없이 "불변식이 성립하는 상태에서 어떤 단계를 밟아도 불변식이 유지된다"를 보인다. `claimTask`의 lock 조건을 뺀 변형에서는 반례가 나오는지도 함께 확인해서, 증명이 아무것도 말하지 않는 경우를 걸러 낸다. 이 모델에는 runner의 `claimTask`만 들어 있다. bot이 task를 시작하는 `startBotTask`는 UPDATE에 lock 조건이 없어서 이 증명의 대상이 아니다.

`stryker.config.json`은 `mask.ts`, `validate.ts`, `db/tasks.ts`의 claim 부분에 변이를 넣고 위 테스트가 그것을 잡는지 센다. 처음 측정한 점수는 59%였고, `validate.ts`의 `parseTaskPatch`에서 살아남은 변이가 많았다. 6분쯤 걸려서 `verify.json`의 full 단계로만 돈다.

검증 단계는 `product/akbun-taskq/verify.json`에 모여 있고, `python3 .github/scripts/verify.py product/akbun-taskq`가 로컬, 클라우드 세션, CI에서 같은 순서로 실행한다.
