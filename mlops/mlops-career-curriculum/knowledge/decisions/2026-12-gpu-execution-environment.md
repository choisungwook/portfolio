---
type: Decision
title: 실습 GPU 환경은 RTX 5060(WSL2)을 기본으로, 안 되는 실습만 RunPod로 한다
description: 기본 환경과 클라우드 GPU 선택, RunPod에서 kind를 쓸 수 없어 생기는 역할 분담
tags: [gpu, environment, runpod, wsl2, kind]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-15T00:00:00Z }
sources:
  - id: vast-docker
    resource: https://docs.vast.ai/instances/docker
    title: Vast.ai instances are Docker containers
  - id: device-plugin-wsl
    resource: https://github.com/NVIDIA/k8s-device-plugin/issues/332
    title: k8s-device-plugin WSL2 support issue
---

# 실습 GPU 환경은 RTX 5060(WSL2)을 기본으로, 안 되는 실습만 RunPod로 한다

## 결정

- 기본 환경은 Windows의 RTX 5060(WSL2)이다. 8B 이상 모델, 멀티 GPU, 엔진이 지원하지 않는 경우만 RunPod를 쓴다.
- 핸즈온을 시작하기 전에 매번 어느 환경을 쓸지 다시 정한다.
- RunPod는 서빙 엔진 벤치마크와 멀티 GPU에만 쓴다. Kubernetes 실습은 WSL2 kind에서 하고, 실제 GPU가 필요 없는 스케줄링 실습은 fake-gpu-operator나 KWOK로 한다.
- MIG는 이론과 3D 도면으로만 다룬다.

## 이유

클라우드 GPU는 AWS보다 싸고 CLI로 자동화할 수 있는 플랫폼이어야 했다. RunPod는 공식 CLI(`runpodctl`)가 있고 시간당 가격이 낮다. 그런데 RunPod와 Vast.ai는 인스턴스 자체가 Docker 컨테이너라서 그 안에서 kind나 k3d를 띄울 수 없다[^vast-docker]. 그래서 Kubernetes 실습을 클라우드 GPU에 맡길 수 없고, 역할을 나눴다.

WSL2는 GPU를 `/dev/nvidia*`가 아니라 `/dev/dxg`로 노출해서 NVIDIA device plugin이 공식 지원되지 않는다[^device-plugin-wsl]. W2에서 동작 여부를 확인하고, 실제 GPU Pod가 필요한 실습이 막히면 그때 가상 머신형 GPU(Lambda Cloud 등)를 따로 정한다. MIG는 호스트 관리자 권한이 필요해서 컨테이너형 클라우드에서도, 소비자 GPU에서도 재현할 수 없다.
