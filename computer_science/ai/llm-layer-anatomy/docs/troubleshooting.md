# 문제 해결

## 익명 다운로드 한도 경고

### 한도 경고 증상

스크립트 실행 시 결과는 출력되지만 아래 경고가 함께 표시됩니다.

```text
Warning: You are sending unauthenticated requests to the HF Hub. Please set a HF_TOKEN to enable higher rate limits and faster downloads.
Your IP address has downloaded a large amount without being logged in over the last 30 days. To protect our platform health, once it reaches the max quota for anonymous downloads, downloads will be throttled or blocked. Log in to use your account's own allowance.
```

### 한도 경고 원인

Hugging Face Hub는 로그인하지 않은 요청의 다운로드량을 IP 단위로 집계합니다. 클라우드 인스턴스나 사내 NAT처럼 여러 사용자가 같은 공인 IP를 쓰는 환경에서는 다른 사용자의 다운로드량까지 합산됩니다. 이 핸즈온을 검증한 환경에서는 경고만 표시되었고 요청이 거부되지는 않았습니다.

### 한도 경고 해결

Hugging Face 계정의 access token을 환경 변수로 설정하면 계정 단위 한도가 적용됩니다.

```bash
export HF_TOKEN=<Hugging Face access token>
```

## 헤더로 집계한 parameter 수가 model card와 다름

### parameter 집계 차이 증상

`inspect_weights.py`를 `openai/gpt-oss-20b`에 실행하면 total이 약 12B로 집계되어 model card의 21B와 다릅니다.

```text
kind            tensors           params   share
expert              144   10,158,981,120   85.0%
attention           216      637,203,456    5.3%
lm_head               1      579,133,440    4.8%
embedding             1      579,133,440    4.8%
router               48        2,212,608    0.0%
norm                 49          141,120    0.0%
total                     11,956,805,184
```

### parameter 집계 차이 원인

스크립트는 tensor의 shape를 모두 곱한 값을 parameter 수로 봅니다. 이 checkpoint는 expert 가중치를 4-bit로 양자화해 dtype `U8` tensor(`*_blocks`)에 byte당 값 2개씩 담고, 양자화 scale을 별도 tensor(`*_scales`)로 저장합니다. 따라서 shape의 곱이 원래 parameter 수의 절반 수준으로 집계됩니다.

### parameter 집계 차이 해결

스크립트는 dtype을 출력하지 않으므로 [3번 문서 1단계](3-weight-inspection.md#1-curl-range-요청으로-헤더-원문-확인)의 curl 헤더 조회로 `dtype`을 확인하고, 양자화된 tensor는 원래 shape로 환산합니다. `down_proj_blocks [32, 2880, 90, 16]`은 `32 × 2880 × 90 × 16 × 2`개의 값이며 `32 × 2880 × 2880`인 expert 32개의 down projection에 해당합니다. 양자화되지 않은 checkpoint(`BF16`, `F32`)에서는 이 문제가 없습니다.
