---
type: Decision
title: 실제 AWS 대신 로컬 IdP, STS, API로 로그를 보여 준다
description: 검증하는 쪽의 로그와 만료 순간을 몇 초 안에 보여 주려고 세 역할을 로컬에 만들었다.
tags: [sts, oidc, sigv4, lab]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-30T09:40:00Z }
---

## 결정

`lab/`에 IdP, STS, API 역할의 HTTP 서버를 띄우고 시나리오 7개를 로그로 보여 준다. JWT는 `pyjwt`, SigV4 서명은 `botocore`가 만들고 서버의 SigV4 검증만 직접 쓴다.

## 이유

- AWS와 GitHub은 거절한 이유를 자세히 알려 주지 않는다. 검증하는 쪽을 직접 띄워야 `sub`, `aud`, 서명, 만료 중 어디에서 막혔는지 한 줄로 보인다.
- STS 자격증명의 최소 수명은 15분이라 영상에서 만료를 보여 주기 어렵다. 로컬에서는 2초로 줄인다.
- 서명까지 직접 만들면 서버와 클라이언트가 같은 실수를 해도 통과한다. AWS SDK가 만든 서명을 검증해야 규격대로 구현했다는 근거가 된다.
- 같은 요청을 5분 안에 다시 보내면 통과한다. SigV4를 과대평가하지 않도록 이 결과를 숨기지 않고 시나리오에 넣었다.
