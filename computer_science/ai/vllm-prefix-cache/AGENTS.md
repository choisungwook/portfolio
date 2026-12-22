# vllm-prefix-cache

vLLM prefix cache의 block 공유와 eviction을 소스 기준으로 정리하고, 연속으로 도착하는 요청을 browser 3D 시뮬레이션으로 해석하는 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

기준 버전은 vLLM 0.35.0이다. GPU 실측은 없고, `sim/engine.js`의 block bookkeeping만 실제 `KVCacheManager`와 대조했다. vLLM 버전을 올리면 `bash verify/run.sh`를 다시 돌려 대조가 유지되는지 먼저 확인한다.

## 고칠 때 지킬 것

- `sim/engine.js`의 할당·반납·hash 등록 순서를 바꾸면 `node --test sim/engine.test.js`와 `bash verify/run.sh`를 둘 다 통과시킨다.
- 시나리오나 기본값을 바꾸면 `node sim/run-scenarios.js`를 다시 돌려 docs의 표와 `imgs/`의 화면을 갱신한다. 수치는 seed가 고정이라 재현된다.
- 화면에 새 지표나 설정을 더할 때는 `adv` class를 붙여 **자세히 보기** 안에 둔다. 기본 화면은 지표 세 개와 해석 한 문장만 보여 준다.
- `sim/index.html`은 외부 library, CDN, network 요청을 쓰지 않는다. `file://`로 열려야 하므로 ES module 대신 일반 script로 `engine.js`를 읽는다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
