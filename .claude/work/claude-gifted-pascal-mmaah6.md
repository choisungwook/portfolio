# COUNT 쿼리 호출 수 증가에 따른 DB·API 부하 핸즈온

- Branch: claude/gifted-pascal-mmaah6

## 실행 계획

- [x] 1. workspace 생성(knowledge 복사, AGENTS.md, README)
- [x] 2. compose(PostgreSQL 16 + FastAPI API), 시드 데이터, 부하 스크립트 작성
- [x] 3. 실측: EXPLAIN BUFFERS, RPS 단계별 DB·API CPU, latency, pool 대기
- [x] 4. 완화책(카운터 테이블) 같은 RPS로 비교 측정
- [x] 5. 문서 작성(setup, 1~3, troubleshooting), 그래프 생성
- [x] 6. mermaid 렌더링 검사, knowledge·루트 README(실습안함) 갱신

## 다음 세션이 알아야 할 것

- docker daemon이 꺼져 있으면 `dockerd &`로 띄운다. Docker Hub는 429가 나서 `mirror.gcr.io/library/...` 이미지를 쓴다
- 로컬 빌드는 sandbox 프록시 CA 때문에 pip가 실패한다. scratchpad에서 CA를 넣은 이미지를 `python:3.12-slim`으로 tag해 우회(저장소 Dockerfile은 그대로)
- 측정은 scratchpad의 run_all.sh(down -v → count → counter → pool40) 순서. pgbench INSERT 실험은 데이터를 바꾸므로 마지막에
- 문서의 COUNTER_RESULT 외 placeholder(POOL40_RESULT, PGBENCH_RESULT, WAITEVENT_RESULT, DRIFT_RESULT, RECONCILE_RESULT)는 측정 후 채운다. `grep -rn _RESULT docs`로 확인
