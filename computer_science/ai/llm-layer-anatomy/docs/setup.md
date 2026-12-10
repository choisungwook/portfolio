# 환경 준비

이 핸즈온은 Python 스크립트 3개로 구성되며, GPU 없이 CPU만으로 실행합니다. 의존성은 각 스크립트 머리의 PEP 723 메타데이터에 고정되어 있어 `uv run`이 실행 시점에 격리된 환경을 만들어 설치합니다. 따라서 가상환경을 따로 만들 필요가 없습니다.

## 요구 사항

| 항목 | 값 | 필요한 시나리오 |
| --- | --- | --- |
| uv | 0.5 이상 | 전체 |
| 네트워크 | `huggingface.co` 접근 | 전체 |
| RAM | 8GB 이상 여유 | 4번(모델을 float32로 올리면 약 5.4GiB 사용) |
| 디스크 | 약 3GB | 4번(`granite-3.0-1b-a400m-instruct` 가중치 2.7GB) |

2번과 3번 시나리오는 `config.json`과 safetensors 헤더만 읽으므로 수 MB 이내의 트래픽으로 끝납니다. 가중치 전체를 내려받는 시나리오는 4번뿐입니다.

## uv 설치

macOS에서는 Homebrew로 uv를 설치합니다.

```bash
brew install uv
```

## 실행 위치

모든 명령은 저장소 루트에서 아래 디렉터리로 이동한 뒤 실행합니다.

```bash
cd computer_science/ai/llm-layer-anatomy
```

## Hugging Face 토큰(선택)

실습에 쓰는 모델은 모두 로그인 없이 받을 수 있는 공개 모델입니다. 다만 익명 요청은 IP 단위로 다운로드 한도가 걸려 있어, 공용 네트워크에서는 경고나 throttling이 발생할 수 있습니다. 그 경우 토큰을 환경 변수로 주입합니다. 증상은 [troubleshooting.md](troubleshooting.md)에 정리했습니다.

```bash
export HF_TOKEN=<Hugging Face access token>
```

## 정리

4번 시나리오에서 내려받은 가중치는 Hugging Face cache에 남습니다. 아래 명령으로 해당 모델만 지웁니다.

```bash
rm -r "$HOME/.cache/huggingface/hub/models--ibm-granite--granite-3.0-1b-a400m-instruct"
```
