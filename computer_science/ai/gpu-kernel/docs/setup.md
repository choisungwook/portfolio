# setup: GPU 커널 실습 환경

이 문서는 [2. 실습 설계](2-handson-plan.md)를 실행하기 위한 환경 준비와 정리 절차입니다. 아직 이 절차로 실습을 진행하지 않았으므로, 처음 실행할 때 막히는 지점은 `docs/troubleshooting.md`를 만들어 남깁니다.

## 필요한 것

| 항목 | 조건 |
|---|---|
| GPU | NVIDIA GPU 1장. 1~4단계는 VRAM 2GB면 충분하고, 5단계는 소형 모델을 올릴 만큼 필요 |
| OS | Linux 또는 WSL2 |
| 드라이버 | `nvidia-smi`가 GPU를 표시하는 상태 |
| 도구 | [uv](https://docs.astral.sh/uv/) |
| C 컴파일러 | `gcc` 또는 `clang`. 3단계의 `torch.compile`이 커널을 생성할 때 사용 |

## 사전 점검

GPU와 드라이버가 보이는지 확인합니다. GPU 이름과 드라이버 버전이 표로 나오면 됩니다.

```bash
nvidia-smi
```

C 컴파일러가 있는지 확인합니다. 없으면 Ubuntu 기준 `sudo apt-get install -y build-essential`로 설치합니다.

```bash
gcc --version
```

저장소 루트에서 workspace로 이동한 뒤 PyTorch가 GPU를 인식하는지 확인합니다. 스크립트와 같은 방식으로 `uv`가 `torch`를 임시 환경에 설치하므로 첫 실행은 내려받는 시간이 걸립니다. `True`와 GPU 이름이 출력되면 1~4단계를 실행할 수 있습니다.

```bash
cd computer_science/ai/gpu-kernel
uv run --with torch python -c "import torch; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0))"
```

## vLLM 설치 (5단계만 해당)

5단계는 vLLM 서버가 필요합니다. 1~4단계와 의존성 버전이 섞이지 않도록 별도 가상환경에 설치합니다.

```bash
uv venv .venv-vllm
uv pip install --python .venv-vllm/bin/python vllm
```

## 정리

스크립트는 파일을 남기지 않습니다. vLLM 가상환경과 5단계에서 생긴 컴파일 캐시를 지우는 명령입니다. Hugging Face 모델 캐시(`~/.cache/huggingface`)는 다른 실습과 공유하므로 필요할 때만 따로 지웁니다.

```bash
rm -rf .venv-vllm ~/.cache/vllm/torch_compile_cache
```
