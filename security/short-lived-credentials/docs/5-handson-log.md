# 5. 발급, 거절, 만료, 탈취를 로그로 보기

IdP, STS, API 서버를 로컬에 띄우고 누가 무엇을 검증하는지 로그로 봅니다. 준비는 [setup.md](setup.md)에 있습니다.

## 이 실습의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 신원 증명, 검증, 발급, 사용, 만료의 다섯 단계 |
| 사용 도구 | [`lab/run.py`](../lab/run.py), `pyjwt`, `botocore` |
| 입력 | 가상의 레포 `akbun/shop`, Role `deploy-role` |
| 작업 | 1. 영구 키, 2. 단기 발급과 만료, 3. 신뢰 정책, 4. SigV4, 5. 탈취, 6. GitHub App, 7. OAuth |
| 달성할 것 | 로그만 보고 어느 단계에서 왜 거절됐는지 말할 수 있는 상태 |

## 로그를 읽는 법

대괄호 안이 행위자입니다. `Client`는 정상 요청자, `Thief`는 도둑, 나머지 셋은 서버입니다. 서버의 `ALLOW`와 `DENY`를 먼저 찾고 그 위의 줄로 이유를 거슬러 올라갑니다. 아래 출력은 시각을 뺐고, 설명에 필요한 줄만 남겼습니다. 키와 토큰 값은 실행할 때마다 바뀝니다. [전체 출력](../results/lab-all.txt)도 있습니다.

실습은 수명을 2초로 줄여 만료를 바로 보여 줍니다. 오류 코드 이름은 AWS와 GitHub의 것을 빌렸지만 응답 형식은 단순하게 줄였습니다. SigV4 서명은 AWS SDK인 `botocore`가 만들고, 실습 서버가 공개된 규격대로 검증합니다.

## 실습

명령은 모두 `security/short-lived-credentials`에서 실행합니다.

### 1. 영구 키에는 발급도 만료도 없음

도둑이 키를 복사한 뒤 받는 응답을 원래 주인의 응답과 비교합니다.

```bash
uv run lab/run.py static
```

```text
[Client] READ_FROM_DISK         file=~/.aws/credentials key=AKIALABSTATICKEY0001
[API   ] ALLOW                  key=AKIALABSTATICKEY0001 who=user/ci-bot action="GET /orders" expires_in=없음
[Thief ] COPY_KEY               key=AKIALABSTATICKEY0001
[API   ] ALLOW                  key=AKIALABSTATICKEY0001 who=user/ci-bot action="GET /orders" expires_in=없음
[Thief ] RESULT                 http=200 body={"ok": true, "principal": "user/ci-bot"}
```

두 `ALLOW` 줄이 똑같습니다. API 서버의 로그에는 도둑을 구별할 단서가 없고 `expires_in=없음`이라 저절로 끝나지도 않습니다.

### 2. 단기 자격증명의 발급부터 만료까지

이번에는 키를 읽는 대신 신원을 증명하는 것부터 시작합니다.

```bash
uv run lab/run.py exchange
```

```text
[Client] PROVE_IDENTITY         repo=akbun/shop aud=sts.lab.local
[IdP   ] ISSUE_ID_TOKEN         sub=repo:akbun/shop:ref:refs/heads/main aud=sts.lab.local ttl=300s
[IdP   ] SERVE_PUBLIC_KEY       kid=idp-key-1
[STS   ] VERIFY_ID_TOKEN        signature=ok iss=ok aud=ok exp=ok
[STS   ] MATCH_TRUST_POLICY     sub=repo:akbun/shop:ref:refs/heads/main role=deploy-role
[STS   ] ISSUE_TEMP_CREDENTIAL  key=ASIA9ACBDAAB4EF52F09 session=job-1001 ttl=2s
[API   ] ALLOW                  key=ASIA9ACBDAAB4EF52F09 who=deploy-role/job-1001 action="GET /orders" expires_in=2.0s
[Client] RESULT                 http=200 body={"ok": true, "principal": "deploy-role/job-1001"}
[Client] WAIT                   seconds=2.5
[API   ] DENY                   code=ExpiredToken reason="만료 후 0.5초 지남"
[Client] RESULT                 http=403 body={"error": "ExpiredToken", "reason": "만료 후 0.5초 지남"}
```

IdP가 서명하고 STS가 공개 키로 확인하는 동안 비밀을 주고받는 줄은 없습니다. 2초짜리 자격증명은 같은 요청에 처음에는 `ALLOW`, 2.5초 뒤에는 `ExpiredToken`을 받습니다. 폐기한 사람은 없고 시간만 지났습니다.

### 3. 신뢰 정책이 남의 증명서를 거절

진짜 IdP가 정상으로 서명한 증명서 두 장을 냅니다. 하나는 다른 레포의 것이고 하나는 다른 서비스용입니다.

```bash
uv run lab/run.py trust
```

```text
[IdP   ] ISSUE_ID_TOKEN         sub=repo:attacker/shop:ref:refs/heads/main aud=sts.lab.local ttl=300s
[STS   ] VERIFY_ID_TOKEN        signature=ok iss=ok aud=ok exp=ok
[STS   ] DENY                   code=AccessDenied reason="신뢰 정책에 없는 sub repo:attacker/shop:ref:refs/heads/main"
[IdP   ] ISSUE_ID_TOKEN         sub=repo:akbun/shop:ref:refs/heads/main aud=other-service ttl=300s
[STS   ] DENY                   code=InvalidIdentityToken reason="Audience doesn't match"
```

첫 번째는 서명 검증을 통과하고도 `sub`에서 거절됩니다. 서명은 "GitHub이 발급했다"만 알려 줄 뿐 "내 레포다"를 알려 주지 않습니다. 두 번째는 `aud`가 달라 거절됩니다. [`lab/sts.py`](../lab/sts.py)에서 `sub`를 비교하는 `if`를 지우고 다시 실행하면 공격자 레포도 자격증명을 받습니다.

### 4. SigV4가 막는 것과 못 막는 것

한 번 서명한 요청을 도둑이 가로챘다고 보고 세 가지로 다시 보냅니다.

```bash
uv run lab/run.py sigv4
```

```text
[Client] SIGN_REQUEST           authorization="AWS4-HMAC-SHA256 Credential=ASIA99EF312ADB546FAF/20261230/ap..."
[API   ] ALLOW                  key=ASIA99EF312ADB546FAF who=deploy-role/job-1001 action="POST /orders" expires_in=3600.0s
[Thief ] TAMPER_BODY            qty=1->999
[API   ] DENY                   code=SignatureDoesNotMatch reason="서명 뒤에 요청 내용이 바뀜"
[Thief ] REPLAY_SAME_REQUEST
[API   ] ALLOW                  key=ASIA99EF312ADB546FAF who=deploy-role/job-1001 action="POST /orders" expires_in=3600.0s
[Thief ] REPLAY_OLD_REQUEST     signed=6분 전
[API   ] DENY                   code=RequestExpired reason="서명한 지 361초 지남, 허용 300초"
```

| 도둑이 한 일 | 결과 | 이유 |
| --- | --- | --- |
| 본문의 수량을 바꿈 | 거절 | 본문 해시가 서명에 들어 있습니다 |
| 그대로 다시 보냄 | **통과** | 5분 안에서는 서명이 여전히 맞습니다 |
| 6분 전에 서명한 요청을 보냄 | 거절 | 요청 시각이 5분을 넘었습니다 |

두 번째 결과가 중요합니다. 이 실습 서버는 같은 요청이 두 번 왔는지 기억하지 않습니다. 그래서 전송 구간은 TLS로 보호하고, 주문처럼 두 번 실행되면 안 되는 API에는 idempotency key를 둡니다.

### 5. 단기 자격증명을 도둑맞았을 때

비밀 키와 세션 토큰까지 모두 복사했다고 봅니다.

```bash
uv run lab/run.py stolen
```

```text
[Thief ] COPY_CREDENTIAL        key=ASIAE4755A772DE4D9ED note=세 값을 모두 복사
[API   ] ALLOW                  key=ASIAE4755A772DE4D9ED who=deploy-role/job-1001 action="GET /orders" expires_in=2.0s
[API   ] DENY                   code=AccessDenied reason="DELETE /orders 권한 없음"
[Thief ] RETRY_AFTER_EXPIRY
[API   ] DENY                   code=ExpiredToken reason="만료 후 0.5초 지남"
```

만료 전에는 도둑도 통과합니다. 다만 `DELETE`는 Role에 없는 권한이라 막히고, 만료 뒤에는 모든 요청이 막힙니다. 단기 자격증명의 효과는 시간과 권한 두 방향에서 나옵니다. `who=deploy-role/job-1001`도 봐 둡니다. 세션 이름 덕분에 어느 job의 자격증명이 샜는지 알 수 있습니다.

### 6. GitHub App의 JWT와 설치 토큰

개인 키로 만든 JWT를 레포 하나짜리 토큰으로 바꾸고, 범위 밖 레포에 접근합니다.

```bash
uv run lab/run.py github-app
```

```text
[Client] SIGN_APP_JWT           app=12345 note=개인 키는 전송하지 않음
[STS   ] VERIFY_APP_JWT         app=12345 signature=ok jwt_ttl=600s
[STS   ] ISSUE_INSTALL_TOKEN    token=ghs_j2aG... repos=['shop-chart'] ttl=3600s
[API   ] ALLOW                  who=app:12345 repo=shop-chart
[Client] RESULT                 http=200 body={"ok": true, "repository": "shop-chart"}
[API   ] DENY                   code=NotFound reason="token 범위 밖의 저장소 payroll"
[Client] RESULT                 http=404 body={"error": "NotFound", "reason": "token 범위 밖의 저장소 payroll"}
```

개인 키는 전송되지 않고 JWT만 갑니다. `jwt_ttl=600s`는 시계 오차를 감안해 발급 시각을 60초 앞당긴 값이라 실제로는 9분 뒤에 끝납니다. 범위 밖 레포는 403이 아니라 404로 답해, 비공개 레포가 있는지도 알려 주지 않습니다.

### 7. OAuth의 PKCE와 refresh token 재사용 감지

도둑이 code를 가로챈 경우와 옛 refresh token을 훔친 경우를 봅니다.

```bash
uv run lab/run.py oauth
```

```text
[IdP   ] ISSUE_CODE             user=akbun code=0sqhcOy1... challenge=_8K0wN4H...
[Thief ] USE_STOLEN_CODE        verifier=모름
[IdP   ] DENY                   code=invalid_grant reason="PKCE verifier 불일치"
[IdP   ] ISSUE_CODE             user=akbun code=bByVL6_T... challenge=_8K0wN4H...
[Client] REDEEM_CODE            code=bByVL6_T... verifier=zFN5g70t...
[IdP   ] VERIFY_PKCE            user=akbun result=ok
[IdP   ] ISSUE_TOKENS           user=akbun grant=authorization_code refresh=q2XRtPFj...
[IdP   ] ISSUE_TOKENS           user=akbun grant=refresh_token refresh=VRbMzUZP...
[Thief ] REUSE_OLD_REFRESH      token=q2XRtPFj...
[IdP   ] DENY                   code=invalid_grant reason="refresh token 재사용 감지, 로그인 전체 폐기"
[Client] REFRESH_AGAIN          token=VRbMzUZP...
[IdP   ] DENY                   code=invalid_grant reason="폐기된 refresh token"
```

도둑은 PKCE 원본을 몰라 code를 쓰지 못합니다. 그다음 정상 사용자가 refresh token을 새것으로 바꾼 뒤에 옛 token이 다시 오자, IdP는 어느 한쪽이 훔친 것이라고 보고 그 로그인 전체를 끊습니다. 마지막 줄에서 정상 사용자도 거절되는 이유입니다. 사용자는 다시 로그인하면 되지만 도둑은 그럴 수 없습니다.

이 재사용 감지는 RFC 9700이 공개 클라이언트에 요구하는 두 방법 중 하나입니다. AWS Sign-In이 같은 방식으로 감지하는지는 `확인 필요`입니다.

## 부록. 실무에서 쓰는 판단

- `ExpiredToken`이면 갱신을, `AccessDenied`면 신뢰 정책과 권한을, `SignatureDoesNotMatch`면 비밀 키와 요청 변형을, `RequestExpired`면 서버 시계를 먼저 봅니다.
- 거절되는 경우를 시험하지 않은 신뢰 정책은 확인되지 않은 정책입니다. 다른 브랜치로 한 번 실행해 봅니다.
- 세션 이름에 실행 번호를 넣으면 사고 때 추적이 쉬워집니다.
