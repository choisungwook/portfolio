---
type: Decision
title: preview와 render는 compositor 하나로 그린다
description: 프레임을 그리는 코드를 한 곳에 두고, 디코드·인코드는 ffmpeg subprocess에 남긴 이유.
tags: [makevideo, compositor, ffmpeg]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

* 프레임은 `crates/compositor`의 shader 하나가 그리고, 배치는 `makevideo_render::layout`이 정함. native monitor 재생, 정지 화면, GPU 설정의 render가 이것을 사용함
* wgpu가 없거나 장치가 없으면 software backend가 같은 프레임을 그림. 두 backend의 결과 차이는 테스트가 확인함
* 디코드, 인코드, 오디오 믹싱은 ffmpeg subprocess에 남기고 프레임은 pipe로 주고받음
* ffmpeg filter graph 경로는 지우지 않음. [CPU 설정의 render](2026-08-one-axis-for-the-graphics-device.md)는 이 경로가 기본이고, GPU 설정에서는 폴백임
* native monitor를 시작하지 못해 media element로 재생할 때는 compositor를 쓰지 않음

## 이유

* preview와 render가 서로 다른 구현이던 때는 둘을 일치시켜 주는 장치가 없었음
* libavcodec을 링크하면 깨진 파일이 subprocess 대신 편집기를 죽이고, 많이 쓰이는 GPL 빌드는 배포 앱에 링크할 수 없음
* pipe 비용은 1080p30 기준 초당 약 250MB. 이 비용 때문에 더 빠른 filter graph 경로를 남김
* WebGPU를 페이지에서 쓰면 WKWebView 지원에 기대야 하고, 같은 shader를 두 언어로 쓰게 되어 원래 문제로 돌아감
