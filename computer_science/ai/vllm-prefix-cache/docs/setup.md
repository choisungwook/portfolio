# Setup

이 핸즈온은 GPU와 모델 없이 실행합니다. 시뮬레이션 화면은 browser만 있으면 되고, 수치 출력과 테스트는 node, 실제 vLLM과의 대조는 Python 가상환경을 씁니다.

## 필요한 도구

| 용도 | 도구 | 확인한 버전 |
|---|---|---|
| 3D 시뮬레이션 화면 | Canvas 2D를 지원하는 browser | Chromium |
| 수치 출력, 테스트 | node | v22 |
| 실제 vLLM과 대조 (선택) | uv, Python 3.12 | vllm 0.35.0 |

## 시뮬레이션 화면 실행

저장소 루트에서 workspace로 이동한 뒤 `sim/index.html`을 browser로 엽니다. 이 파일은 같은 디렉터리의 `engine.js`만 읽고 network 요청을 보내지 않으므로 web server가 필요 없습니다.

```bash
cd computer_science/ai/vllm-prefix-cache
open sim/index.html
```

Linux에서는 `open` 대신 `xdg-open`을 씁니다. 종료는 browser tab을 닫으면 됩니다.

## vLLM 대조 환경 설치 (선택)

[2번 문서의 9단계](./2-continuous-arrival-simulation.md#9-실제-vllm-kvcachemanager와-block-단위-대조)에서만 씁니다. vLLM의 KV cache bookkeeping 코드만 CPU에서 호출하므로 `--torch-backend cpu`로 CUDA wheel을 받지 않게 합니다. 설치 크기는 약 5.6GB입니다.

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python --torch-backend cpu "vllm==0.35.0"
```

정리할 때는 가상환경 디렉터리를 지웁니다.

```bash
rm -rf .venv
```
