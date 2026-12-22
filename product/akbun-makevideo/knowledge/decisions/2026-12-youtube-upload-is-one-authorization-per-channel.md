---
type: Decision
title: YouTube 업로드는 채널마다 OAuth 승인을 따로 받고 토큰을 앱 설정 폴더에 둔다
description: 브랜드 계정 선택을 Google 동의 화면에 맡기고, 연결한 채널 목록과 기본 채널을 0600 파일에 저장한 결정.
tags: [youtube, oauth, upload, ui]
generated: { by: claude-code/unknown, at: "2026-12-22T02:00:00Z" }
sources:
  - id: oauth-native
    resource: https://developers.google.com/identity/protocols/oauth2/native-app
    title: OAuth 2.0 for iOS & Desktop Apps
  - id: resumable
    resource: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
    title: Resumable Uploads
  - id: revision
    resource: https://developers.google.com/youtube/v3/revision_history
    title: YouTube Data API revision history
---

## 결정

- 로그인은 브라우저에서 받는 OAuth authorization code + PKCE이고, 앱은 127.0.0.1의 임시 포트에서 redirect를 기다린다.[^oauth-native]
- 채널 하나가 승인 한 번이다. 연결한 채널마다 refresh token을 따로 저장하고, 업로드할 때 목록에서 고른다. 처음 연결한 채널이 기본 채널이 된다.
- OAuth client는 사용자가 자기 Google Cloud 프로젝트에서 만들어 입력한다.
- client와 refresh token은 앱 설정 폴더의 `youtube.json`에 0600 권한으로 저장한다. access token은 저장하지 않는다.
- 파일은 8MiB씩 resumable upload로 보내고, 실패한 뒤에는 같은 조각을 다시 보내지 않고 세션에 받은 위치를 먼저 묻는다.[^resumable]
- 화면은 한 번에 한 단계만 보여 준다. 업로드 양식에는 다섯 줄만 두고 나머지는 More에 접는다.

## 이유

한 Google 계정의 여러 브랜드 채널을 토큰 하나로 나열하는 API는 공식 문서에 없다. `channels.list?mine=true`는 승인할 때 고른 채널 하나만 돌려준다. 그래서 채널 선택 화면을 앱이 만들 수 없고, Google 동의 화면이 보여 주는 선택을 그대로 쓴다. `prompt=consent select_account`를 붙이지 않으면 두 번째 연결에서 Google이 첫 선택을 조용히 다시 써서 다른 채널을 고를 기회가 없다.

client를 코드에 넣지 않은 이유는 저장소가 공개이기 때문이다. 넣으면 누구나 그 client의 할당량을 쓰게 된다. 대신 설정이 한 번 필요해졌고, 그 화면은 채널이 하나라도 연결되면 다시 나오지 않는다.

토큰을 OS keychain이 아닌 파일에 둔 것은 당시 조건에서의 선택이다. keychain crate는 macOS에서만 실제 경로가 컴파일되는데 이 변경을 검증한 환경은 Linux였고, 검증하지 못한 코드를 release에 넣는 것보다 권한을 좁힌 파일이 낫다고 판단했다. refresh token이 노출되면 그 채널에 업로드할 수 있으므로, macOS 빌드에서 검증할 수 있게 되면 keychain으로 옮길 만하다. 이때 `accounts.rs`의 `load`와 `save`만 바뀐다.

조각을 다시 보내지 않고 위치를 묻는 이유는 응답만 잃고 조각은 도착한 경우가 있기 때문이다. 이 경우 같은 조각을 다시 보내면 세션의 위치와 어긋난다. `tests/flow.rs`의 가짜 서버가 이 상황을 만들고, 조각이 세션의 끝이 아닌 곳에서 시작하면 실패한다.

공개 범위를 항상 보내는 이유는 생략하면 YouTube 기본값이 public이기 때문이다. 2026-11-02부터 미심사 프로젝트의 업로드가 private으로 고정되지 않으므로,[^revision] 기본값을 Private으로 두는 것이 실수로 공개되는 일을 막는 유일한 장치다.

화면을 단계로 나눈 것은 OAuth 설정, 채널 관리, 업로드 정보가 한 화면에 모이면 매번 쓰는 다섯 항목이 한 번 쓰는 항목에 묻히기 때문이다. 채널이 하나일 때는 기본 채널 질문도 숨긴다.
