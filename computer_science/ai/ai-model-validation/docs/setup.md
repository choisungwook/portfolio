# 환경 준비

Apple Silicon Mac(메모리 16GB)을 기준으로 썼습니다. 메모리가 더 많은 MacBook Pro에서도 같은 순서로 진행합니다.

## 준비물

| 항목 | 필요한 양 |
|---|---|
| 여유 메모리 | 약 7GB. 부족하면 실행 전에 프로그램이 알려 주고 멈춤 |
| 디스크 | 약 9GB |
| Ollama | 내 컴퓨터에서 AI 모델을 실행하는 프로그램. 0.40.25에서 확인 |
| uv | Python 실행 도구 |

## 설치

[Homebrew](https://brew.sh/)로 두 프로그램을 설치하고 Ollama를 시작합니다.

```bash
brew install ollama uv
brew services start ollama
```

이미 Ollama가 있다면 버전부터 확인합니다. 오래된 버전에서는 모델을 받을 때 `requires a newer version of Ollama`라는 오류가 납니다.

```bash
ollama --version
```

오류가 나면 다음 명령으로 업그레이드합니다.

```bash
brew upgrade ollama
brew services restart ollama
```

## 모델 내려받기

비교할 모델 두 개를 받습니다. 모두 합쳐 약 8GB입니다.

```bash
ollama pull gemma3:4b
ollama pull gemma4:e2b-it-q4_K_M
```

| 역할 | 모델 | 크기 |
|---|---|---|
| 기존 모델 | `gemma3:4b` | 3.4GB |
| 추가된 모델 | `gemma4:e2b-it-q4_K_M` | 4.6GB |

이름을 줄여 `gemma4:e2b`로 받으면 Mac에서는 7.5GB짜리 다른 파일이 내려오므로 끝까지 정확히 입력합니다.

다른 모델로 바꾸려면 [`run.py`](../model_check/run.py)의 `MODELS`를 고칩니다. 모델 파일은 여유 메모리에서 2GiB를 뺀 값의 85%보다 작아야 하므로, 16GB Mac이라면 6GB 이하를 고릅니다.

## 메모리가 넘치지 않게 하는 방법

모델은 파일 크기보다 조금 더 많은 메모리를 씁니다. 메모리가 모자라면 컴퓨터가 디스크를 대신 쓰면서 매우 느려지거나 프로그램이 종료됩니다. 이 실습의 프로그램은 다음과 같이 막습니다.

1. 시작하기 전에 여유 메모리를 잽니다. 모델 크기의 1.15배에 2GiB를 더한 만큼이 없으면 시작하지 않습니다.
2. 두 모델을 동시에 올리지 않습니다. 한 모델이 끝나면 메모리에서 내리고, 내려간 것을 확인합니다.
3. 한 번에 한 문제만 보내고, 한 번에 읽는 글의 길이도 4,096토큰으로 제한합니다.

16GB M4 Mac에서 실행하는 동안 여유 메모리가 가장 적었을 때는 3.0GiB였습니다. 실행이 끝나면 이 값(`lowest memory available`)을 화면에 보여 줍니다.

## 정리

실습이 끝나면 모델을 지워 디스크를 비울 수 있습니다.

```bash
ollama rm gemma3:4b gemma4:e2b-it-q4_K_M
```
