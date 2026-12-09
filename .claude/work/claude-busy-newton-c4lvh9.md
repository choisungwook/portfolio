# 리눅스 서버 n초 스냅샷 비교 트러블슈팅 핸즈온

- Branch: claude/busy-newton-c4lvh9

## 실행 계획

- [x] 1. workspace 생성, knowledge 복사
- [x] 2. 스냅샷 diff 스크립트 작성과 컨테이너 실행
- [x] 3. sysstat(pidstat, sar, nstat) 실행 결과 수집
- [x] 4. docs 작성 (setup, 개념, sysstat, below 이론)
- [x] 5. README, AGENTS.md, 루트 README 목차, knowledge
- [x] 6. mermaid 렌더링 검사

## 다음 세션이 알아야 할 것

- 컨테이너는 cgroup v1, swap 없음, netem 없음 → below와 재전송 재현 불가, 이론만
