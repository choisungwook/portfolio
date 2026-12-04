# aws/s3-parquet 핸즈온 추가

- Branch: claude/parquet-s3-storage-4d1062

## 실행 계획

- [x] 1. compose.yaml(aws-emulator 이미지 재사용)과 실험 코드 작성
- [x] 2. emulator에서 실험 실행, 수치 확보
- [x] 3. codex gpt-6.1-terra로 haru 다이어그램 생성 (imgs/)
- [x] 4. docs, README, AGENTS.md, knowledge, 루트 README 목차
- [x] 5. 문서 명령 처음부터 재현, mermaid 렌더링

## 다음 세션이 알아야 할 것

- commit, push, PR은 지시 전까지 하지 않음
- S3 지연은 emulator에 없으므로 판단 기준은 요청 수와 전송 바이트

# computer_science/spiffe 핸즈온 추가 (같은 branch, 독립 workspace)

## 실행 계획

- [x] 1. 루트 README 132번을 (실습안함)으로 변경
- [x] 2. compose(SPIRE 1.16.0 server·agent 2벌)와 Go workload 작성, 실행
- [x] 3. 시나리오 6개 문서 작성 (실행한 출력으로)
- [x] 4. `down -v` 뒤 처음부터 재현, mermaid 렌더링, 링크 검사
- [x] 5. knowledge, 루트 README 133번

## 다음 세션이 알아야 할 것

- 사용자 요청으로 security/에서 computer_science/spiffe로 옮김
- 시나리오 순서: 기능 지도, attestation, SVID 구조, mTLS와 rotation, federation, 한계
