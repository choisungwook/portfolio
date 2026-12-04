# akbun-aws-emulator-console Agent Guide

## 작업 전에 읽을 것

- `wiki/index.md`와 작업 영역의 wiki 문서
- `knowledge/index.md`와 걸리는 decision
- `workspace/emulator-baseline.json`: 콘솔이 마지막으로 맞춘 AWS Emulator release와 CLI 옵션

## AWS Emulator 버전 추적

콘솔은 `workspace/emulator-baseline.json`의 `release`까지 확인된 상태다. 에뮬레이터 동작에 닿는 작업(서비스 추가, 화면 수정, 오류 처리)은 이 값에서 시작해 이 값을 옮기고 끝낸다.

1. 차이를 뽑는다. `node workspace/scripts/emulator-changes.mjs`는 baseline 이후 release 노트 중 콘솔이 쓰는 서비스에 닿는 항목, `feat:` 항목, CLI 옵션 변화, 그리고 GitHub compare 링크를 출력한다.
2. 판단은 GitHub 원본으로 한다. 기억이나 추측으로 "지원한다, 안 한다"를 말하지 않는다.
   - 서비스 존재: `aws/aws-emulator`의 `services/service-com-amazonaws-<service>-*` 디렉터리
   - 서비스 동작: 같은 저장소 `core/router/tests/all/<service>_*.rs` 테스트, `issues/things-that-now-work/`와 `issues/things-that-do-not-work/`
   - 변경 이력: release 노트(`gh api repos/aws/aws-emulator/releases`)와 compare 링크의 diff
   - 정확도: `aws/aws-emulator-evaluation-suite`의 `manifest.jsonl` 검사 항목
3. 콘솔, `workspace/test/mock-emulator.mjs`, 테스트를 함께 고친다. 없어진 옵션이나 operation은 UI를 지운다.
4. 끝나면 `node workspace/scripts/emulator-changes.mjs --update`로 baseline을 확인한 최신 release로 옮기고 같은 commit에 싣는다. release note에 `Checked against AWS Emulator <release>`를 적는다.

baseline을 옮기지 않고 끝내면 다음 작업이 이미 확인한 release를 다시 본다. 확인하지 않은 release까지 옮기면 놓친 변경이 영영 보고되지 않는다.

## 검증

workspace에서 단위 테스트와 Rust core 테스트를 실행한다.

```bash
npm test && cargo test --manifest-path src-tauri/Cargo.toml -p emulator-console-core
```
