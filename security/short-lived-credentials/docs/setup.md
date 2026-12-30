# 실습 환경 준비

로컬 실습에는 [uv](https://docs.astral.sh/uv/)만 필요합니다. AWS와 GitHub 계정은 쓰지 않습니다.

## 실행

저장소 루트에서 workspace로 이동하고 전체 시나리오를 한 번 실행합니다. 첫 실행에서는 uv가 `pyjwt`와 `botocore`를 내려받습니다.

```bash
cd security/short-lived-credentials
uv run lab/run.py all
```

시나리오마다 `기대한 결과`가 나오면 준비가 끝난 것입니다. 서버 세 개는 `127.0.0.1`의 9101, 9102, 9103 포트를 쓰고 스크립트가 끝나면 함께 종료됩니다. `Address already in use`가 나오면 그 포트를 쓰는 프로그램을 먼저 끕니다.

## 정리

남는 서버나 파일은 없습니다. 내려받은 패키지까지 지우려면 uv 캐시를 비웁니다. 다른 프로젝트의 캐시도 함께 지워집니다.

```bash
uv cache clean
```
