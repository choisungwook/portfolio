---
type: Topic
title: SPIRE에서 SVID 회수는 TTL만큼 늦다
description: entry 삭제, 서버 장애, 탈취가 모두 SVID 만료 시각에 결과가 정해진다는 실측.
tags: [spiffe, spire, ttl, revocation]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-02T00:30:00Z }
---

# SPIRE에서 SVID 회수는 TTL만큼 늦다

SPIRE 1.16.0, TTL 60초(유효기간 70초, notBefore 10초 앞당김)로 잰 결과다. 세 실험의 끝이 모두 이미 발급된 SVID의 `notAfter`에서 정해졌다.

| 사건 | 그 뒤 동작 |
|---|---|
| registration entry 삭제 | 약 50초 동안 정상 호출, SVID 만료 시점부터 거부 |
| SPIRE Server 정지 | 약 40초 동안 정상 호출, 만료 뒤 양쪽이 서로 거부. 복구는 서버 재기동이 아니라 agent의 다음 재시도 시각에 정해짐(5초, 40초 이상 두 번 관찰) |
| SVID와 키 유출 | 만료까지 다른 컨테이너에서 그대로 사용 가능 |

agent는 수명의 절반쯤 남았을 때 갱신했다(23~30초 간격). 그래서 TTL 하나가 "탈취 허용 시간"과 "서버 무중단 요구 시간"을 동시에 정한다. 즉시 회수가 필요하면 인가 계층의 deny list나 연결 최대 수명으로 보완한다. 자세한 절차는 [7번 시나리오](../../docs/7-limits.md).
