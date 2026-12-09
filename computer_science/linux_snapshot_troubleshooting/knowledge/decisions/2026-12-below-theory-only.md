---
type: Decision
title: below와 재전송·swap 시나리오는 이론으로만 남김
description: 실행 환경이 cgroup v1이고 swap과 netem이 없어 below, TCP 재전송, 프로세스별 swap은 실측 없이 이론과 명령만 남긴다
tags: [linux, below, sysstat, troubleshooting]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-09T00:00:00Z }
sources:
  - id: below-readme
    resource: https://github.com/facebookincubator/below
    title: below README (cgroup1 미지원 명시)
---

# below와 재전송·swap 시나리오는 이론으로만 남김

## 결정

`/proc` 직접 diff, `pidstat`, `sar`, `nstat`은 실측 출력을 싣고, below·TCP 재전송·프로세스별 swap은 명령과 원리만 남긴다. 루트 README 목차에는 `(실습안함)`으로 표기한다.

## 이유

실행 환경(Ubuntu 24.04 컨테이너)이 cgroup v1이었고 below는 cgroup v1을 지원하지 않는다[^below-readme]. 커널에 `sch_netem`이 없어 패킷 손실을 만들 수 없었고 swap도 없었다. 실측하지 않은 출력을 문서에 넣으면 재현 가능성 원칙에 어긋나므로 출력 없이 명령만 남겼다. cgroup v2·swap·netem이 있는 가상 머신(예: EC2 Amazon Linux 2023, `dnf install below`)에서 실습을 추가할 수 있다.
