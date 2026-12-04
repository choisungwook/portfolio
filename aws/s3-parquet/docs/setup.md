# 실습 환경 준비

모든 시나리오가 쓰는 환경입니다. 2026년 11월에 나온 AWS Emulator를 Docker로 띄우고 S3만 사용합니다. emulator 자체의 원리와 한계는 [AWS Emulator 핸즈온](../../aws-emulator/README.md)에 있습니다.

## 준비물

| 항목 | 확인한 버전 | 용도 |
|---|---|---|
| Docker Desktop | 29.9.3 (arm64), 메모리 15.6GiB | emulator 실행. 컨테이너에 6GiB를 줍니다 |
| AWS CLI | 2.40.2 | S3 API 직접 호출 |
| uv | 0.11.17 | Python 실습 실행. pyarrow, DuckDB, boto3를 [lab/pyproject.toml](../lab/pyproject.toml)에 고정했습니다 |

이미지는 [aws-emulator의 Dockerfile](../../aws-emulator/docker/Dockerfile)로 빌드합니다. Intel Mac이면 그 파일의 `aarch64`를 `x86_64`로 바꿉니다.

## up

저장소 루트에서 시작합니다. 9297 포트를 쓰므로 AWS Emulator 핸즈온의 컨테이너가 떠 있으면 먼저 멈춥니다.

```bash
cd aws/s3-parquet
mkdir -p ~/.aws/emulator
docker compose up -d --build
```

health check가 `ok`를 돌려주면 준비가 끝난 것입니다.

```bash
curl -s --cacert ~/.aws/emulator/9297/ca.pem https://127.0.0.1:9297/__admin/health
```

문서의 수치는 아래 버전에서 나왔습니다. LTS 최신판을 받으므로 빌드 시점마다 달라집니다.

```text
Version: 1.0.978
Release date: 2026.12.01
```

## 연결

[emulator.env](../emulator.env)가 셸의 실제 AWS 자격 증명 변수를 지우고 endpoint를 emulator로 바꿉니다. 실습 명령은 이 셸에서 `lab/` 디렉터리로 이동해 실행합니다.

```bash
source emulator.env
cd lab
aws sts get-caller-identity --query Account
```

```text
"000000000000"
```

계정이 `000000000000`이 아니면 요청이 실제 AWS로 가고 있습니다. Python 코드는 endpoint가 `127.0.0.1`이 아니면 `NotEmulatorError`로 멈추지만([common.py](../lab/common.py)), AWS CLI에는 그런 장치가 없으므로 이 값을 먼저 봅니다.

## 지연 주입 켜고 끄기

emulator는 같은 PC에 있어 왕복 지연이 1ms도 되지 않습니다. AWS 문서는 S3의 작은 객체 지연을 100~200ms로 안내합니다. 요청 수가 시간에 주는 영향을 보려면 응답마다 30ms를 더하는 `latency` 컨테이너를 띄웁니다. 시나리오 6의 작은 파일 실험에서 사용합니다.

```bash
docker compose --profile latency up -d latency
docker compose --profile latency logs latency
```

```text
latency-1  | delay 30ms on
```

컨테이너를 멈추면 `tc` 설정도 지워집니다.

```bash
docker compose --profile latency rm -sf latency
```

## down

emulator는 모든 객체를 메모리에 두므로 컨테이너를 내리면 실습 데이터가 사라집니다.

```bash
docker compose --profile latency down -v
```

## 데이터가 1GiB를 넘지 않게 유지하기

emulator v1.0.978의 S3는 저장한 객체와 미완료 part를 합쳐 1GiB에 가까워지면 `UploadPart`를 `SERVICE_UNAVAILABLE`로 거부했습니다. 1,015MiB까지는 올라갔고 그다음 업로드부터 실패했습니다. `PutObject` 한 번에 16MiB 이상을 보내면 `413 Content Too Large`가 나왔습니다. 이 한도는 공식 User Guide에서 확인한 페이지에 적혀 있지 않았고, 실제 S3의 한도도 아닙니다. 실습 데이터를 300만 행으로 정하고 시나리오마다 큰 객체를 지우는 이유입니다.

## 참고 문서

1. [What is AWS Emulator?](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html)
2. [Optimizing Amazon S3 performance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html)
