# vLLM prefix cache 이론과 3D 시뮬레이션 핸즈온

- Branch: claude/eloquent-dirac-jyejrv
- Workspace: computer_science/ai/vllm-prefix-cache

## 실행 계획

- [x] 1. vLLM 0.35.0 소스(block_pool, kv_cache_manager)로 동작 확인
- [x] 2. sim/engine.js: block pool·hash chain·free queue·scheduler 모델
- [x] 3. verify/: 실제 vLLM KVCacheManager와 engine의 block 단위 대조
- [x] 4. sim/index.html: 외부 의존성 없는 3D 인터랙티브 화면
- [x] 5. sim/run-scenarios.mjs 실행 결과를 docs에 반영
- [x] 6. docs(1 이론, 2 시뮬레이션, setup), README, AGENTS, 루트 README 목차
- [x] 7. knowledge 기록, mermaid 렌더링 검사

## 다음 세션이 알아야 할 것

- vLLM wheel은 PyPI에서 받아 CPU로 KVCacheManager만 구동한다(`uv pip install --torch-backend cpu vllm==0.35.0`). GPU는 쓰지 않는다.
- engine의 block id는 1부터 시작한다. vLLM이 0번을 null block으로 떼어 두기 때문이다.
- 대조는 `PYTHON=<venv python> bash verify/run.sh`로 돌린다. 20건 모두 block id까지 일치했다.
- 남은 일은 없다. PR을 만들 때 이 파일을 지운다.
