# YouTube 업로드

렌더한 파일을 앱 안에서 YouTube에 올린다. 로그인은 브라우저에서 Google이 직접 받고, 앱은 그 결과로 나온 토큰만 받는다. 앱에 비밀번호를 입력하는 화면은 없다.

## 준비: OAuth client 만들기

YouTube API는 "어느 앱이 요청하는가"를 OAuth client로 구분한다. 이 저장소는 공개라서 client를 코드에 넣어 둘 수 없고, 각자 자기 Google Cloud 프로젝트에서 하나 만들어 쓴다. 한 번만 하면 된다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 만들거나 고른다.
2. API 및 서비스 → 라이브러리에서 YouTube Data API v3를 사용 설정한다.
3. OAuth 동의 화면을 만든다. 사용자 유형은 외부, 테스트 사용자에 자기 Google 계정을 넣는다.
4. 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID에서 애플리케이션 유형을 데스크톱 앱으로 고른다.
5. 만들어진 클라이언트 ID와 클라이언트 보안 비밀번호를 복사한다.

동의 화면을 테스트 상태로 두면 Google이 로그인 유지 기간을 7일로 제한한다. 7일마다 다시 연결하는 것이 번거로우면 동의 화면을 프로덕션으로 게시한다. 혼자 쓰는 client는 심사를 받지 않아도 동작하고, 로그인할 때 확인되지 않은 앱이라는 경고가 한 번 나온다.

## 채널 연결

맨 아래 Deliver에서 Upload a video to YouTube…를 누른다. 처음에는 연결 화면이 나온다.

1. Client ID와 Client secret을 붙여 넣고 Connect channel을 누른다.
2. 브라우저가 열리면 Google 계정을 고르고, 이어서 올릴 채널을 고른다. 한 계정에 브랜드 계정이 여러 개 있으면 이 단계에서 목록이 나온다.
3. 허용을 누르면 브라우저에 연결 완료가 표시되고, 앱은 업로드 화면으로 넘어간다.

Google은 로그인 한 번에 채널 하나만 내준다. 채널을 더 쓰려면 업로드 화면의 Channel 목록 맨 아래 Add another channel…을 골라 같은 과정을 한 번 더 거치고, 그때 다른 채널을 고른다. 두 번째부터는 Client ID를 다시 묻지 않는다.

## 업로드

업로드 화면에 보이는 항목은 다음과 같다.

| 항목 | 설명 |
|---|---|
| Channel | 올릴 채널. 기본 채널이 미리 선택된다 |
| File | 방금 끝난 렌더. 다른 파일은 Choose…로 고른다 |
| Title | 처음에는 프로젝트 이름 |
| Description | 타임라인에 이름 있는 마커가 있으면 Add chapters from markers가 나타난다 |
| Visibility | Private(기본), Unlisted, Public |

More를 펼치면 Tags, Made with AI, Made for kids, Use this channel by default, Disconnect this channel이 있다. 평소에는 접혀 있다.

- 기본 채널은 처음 연결한 채널이다. 바꾸려면 Channel에서 그 채널을 고르고 More → Use this channel by default를 켠다.
- 영상 생성 모델로 만든 장면이 실제처럼 보이면 Made with AI를 켠다. YouTube의 변경·합성 콘텐츠 표시에 해당한다.
- 렌더가 끝난 화면의 Upload to YouTube… 버튼으로도 같은 화면이 열린다.
- 제목과 설명은 프로젝트별로 기억한다. 업로드가 실패해도 다시 쓰지 않아도 된다.

챕터는 YouTube 규칙을 지킬 때만 들어간다. 이름 있는 마커가 셋 이상이고, 첫 마커가 타임라인 맨 앞에 있고, 각 구간이 10초 이상이어야 한다. 어긋나면 무엇이 어긋났는지 화면에 나온다.

## 진행과 실패

파일은 8MB씩 나누어 보낸다. 연결이 끊기면 YouTube에 어디까지 받았는지 물어보고 그 뒤부터 이어 보낸다. Cancel upload는 보내던 조각이 끝난 뒤 멈춘다. Hide로 화면을 닫아도 업로드는 계속되고, 다시 열면 진행 화면이 나온다. 닫아 둔 사이에 끝났으면 다시 열 때 결과가 먼저 나온다.

끝나면 YouTube가 실제로 적용한 공개 범위를 보여 준다. 요청한 것과 다르면 그 사실도 함께 적는다.

| 메시지 | 원인과 해결 |
|---|---|
| Connect this channel again | 로그인이 만료되었거나 Google 계정에서 접근 권한을 지웠다. Channel → Add another channel…로 같은 채널을 다시 연결한다 |
| Access was not granted | 동의 화면에서 취소했다. 다시 연결한다 |
| This Google account has no YouTube channel | 고른 계정에 채널이 없다. youtube.com에서 채널을 먼저 만든다 |
| YouTube answered 403 … quota | 하루 업로드 한도를 넘었다. 기본 한도는 프로젝트당 하루 100건이다 |

## 저장되는 것

채널 이름과 로그인 유지용 토큰은 앱 설정 폴더의 `youtube.json`에 저장된다. macOS에서는 `~/Library/Application Support/io.akbun.makevideo/youtube.json`이고 본인만 읽을 수 있는 권한(0600)이다. 프로젝트 파일에는 아무것도 들어가지 않으므로 프로젝트를 공유해도 계정 정보는 따라가지 않는다.

Disconnect this channel은 이 파일에서 채널을 지우고 Google에 토큰 폐기를 요청한다.
