# akbun-storyboard 사용자 매뉴얼

akbun-storyboard는 영상 한 편을 끝없이 넓은 보드 위에서 씬 단위로 계획하는 데스크톱 앱이다. 씬은 그림 한 장과 그 아래 두 줄, 화면에 보일 내용과 들릴 말로 이루어진다. 마우스로 어디든 옮길 수 있고, 메모와 참고 그림도 같은 보드에 놓는다. AI agent(Claude, Codex, Gemini)는 앱과 함께 설치되는 `akbun-storyboard` 명령으로 같은 보드를 고치고, 그 변경은 열려 있는 화면에 2초 안에 나타난다.

처음이라면 "설치"와 "보드 다루기"를 읽고, 그다음은 필요한 부분만 골라 읽으면 된다.

## 목차

- [설치](#설치)
- [보드 다루기](#보드-다루기)
- [스토리보드 만들기](#스토리보드-만들기)
- [씬 자세히 적기](#씬-자세히-적기)
- [시트로 모습 맞추기](#시트로-모습-맞추기)
- [AI와 함께 고치기](#ai와-함께-고치기)
- [미리보기](#미리보기)
- [저장하고 내보내기](#저장하고-내보내기)
- [아이패드에서 그림 올리기](#아이패드에서-그림-올리기)
- [디스크 용량](#디스크-용량)
- [CLI 빠른 참조](#cli-빠른-참조)
- [키보드와 마우스](#키보드와-마우스)
- [문제 해결](#문제-해결)

## 설치

### macOS (Apple Silicon)

1. [릴리스 페이지](https://github.com/choisungwook/portfolio/releases?q=akbun-storyboard)에서 `akbun-storyboard_<버전>_aarch64.dmg`를 받아 연다.
2. akbun-storyboard를 Applications 폴더로 끌어다 놓는다.
3. 서명하지 않은 빌드라 macOS가 처음 실행을 막는다. 아래 명령으로 격리 표시를 한 번 지운다.

```bash
xattr -cr /Applications/akbun-storyboard.app
```

4. 앱을 연다. 이때 AI가 쓸 `akbun-storyboard` 명령이 `~/.local/bin`에 함께 설치된다.

명령은 앱 안의 실행 파일을 가리키는 링크라서 앱과 명령의 버전은 항상 같다. 그 자리에 예전 버전의 akbun-storyboard가 있으면 새것으로 바뀌고, 이름만 같은 다른 프로그램이 있으면 건드리지 않는다. 터미널에서 명령을 찾지 못하면 아래 줄을 `~/.zshrc`에 더한다.

```bash
export PATH="$HOME/.local/bin:$PATH"
```

새 버전은 앱 메뉴의 akbun-storyboard > Check for Updates…로 받는다. 앱이 다시 시작되면 명령과 설치해 둔 skill도 새 버전이 된다.

### Windows, Linux, Intel Mac

데스크톱 앱 대신 실행 파일 하나를 받아 브라우저로 같은 보드를 연다.

| 컴퓨터 | 파일 |
|---|---|
| Intel Mac | `akbun-storyboard-x86_64-apple-darwin.tar.gz` |
| Windows | `akbun-storyboard-x86_64-pc-windows-msvc.zip` |
| Linux | `akbun-storyboard-x86_64-unknown-linux-gnu.tar.gz` |

압축을 풀어 나온 `akbun-storyboard`를 PATH에 있는 폴더에 두고 아래 명령을 실행한다. 끌 때는 Ctrl+C를 누른다.

```bash
akbun-storyboard serve --open
```

Windows에서 SmartScreen 경고가 나오면 "추가 정보"를 누르고 "실행"을 고른다.

### 0.3.0 이전 버전을 쓰던 경우

데이터는 같은 폴더를 그대로 쓰므로 옮길 것이 없다. 처음 열 때 데이터베이스에 카드 위치를 담을 칸이 더해진다. `/usr/local/bin`에 직접 넣어 둔 예전 실행 파일이 남아 있으면 AI가 옛 버전을 부를 수 있다. 보드 메뉴의 Connect AI가 그런 파일을 찾아 알려 주므로 지운다.

### 데이터 위치

| 무엇 | 기본 위치 |
|---|---|
| 프로젝트, 씬, 댓글 등 모든 글 | `~/.akbun-storyboard/storyboard.db` |
| 그림과 사진 | `~/.akbun-storyboard/media/` |

앱을 지워도 이 폴더는 남는다.

## 보드 다루기

보드에는 끝이 없다. 빈 곳을 끌면 화면이 움직이고, 두 손가락으로 밀거나 휠을 굴려도 움직인다. 트랙패드를 오므리고 벌리거나 Cmd를 누른 채 휠을 굴리면 마우스가 있는 자리를 중심으로 축소되고 확대된다. 휠 버튼을 누른 채 위로 밀면 확대, 아래로 당기면 축소되고, 누른 채 휠을 굴려도 된다. 보드에서 길을 잃으면 Space를 누른다. 고른 카드가 화면 가운데로 오고, 고른 것이 없으면 보드 전체가 화면에 맞게 들어온다. 멀리서는 그림과 번호, 구간 이름만 남아 전체 흐름이 보이고, 가까이 가면 글과 촬영 메모가 나온다.

| 위치 | 있는 것 |
|---|---|
| 왼쪽 위 | 보드 제목. 누르면 다른 보드, 저장과 내보내기, Connect AI, Storage가 나온다 |
| 오른쪽 위 | 열린 댓글 수, Play |
| 아래 가운데 | Add scene, Note, Image |
| 오른쪽 아래 | Tidy up, 축소와 확대, Fit(전체 보기) |
| 맨 아래 막대 | Storyboard와 Sheets 페이지 바꾸기 |

카드를 하나 고르면 그 위에 작은 도구 막대가 뜬다. 자세한 항목은 Details를 눌렀을 때만 오른쪽에 열린다.

### 카드 옮기기와 순서 바꾸기

씬 카드를 끌어 원하는 곳에 놓는다. 카드를 잇는 선이 재생 순서이고, 위치를 바꿔도 순서는 그대로다. 그래서 같은 장면의 다른 안을 옆에 모아 두거나 구간을 멀리 떼어 놓아도 영상의 흐름은 흐트러지지 않는다.

순서를 바꾸는 방법은 두 가지다.

- 카드를 다른 두 씬을 잇는 선의 가운데로 끌면 선이 파랗게 변한다. 그때 놓으면 그 사이로 들어간다.
- 카드를 고른 뒤 왼쪽 위 번호를 눌러 새 번호를 적는다.

처음에는 카드가 순서대로 다섯 개씩 줄지어 놓인다. 카드를 한 번이라도 옮기면 그때부터 모든 카드가 놓아둔 자리에 머문다. 다시 줄지어 놓고 싶으면 Tidy up을 누른다. 메모는 씬 왼쪽에 모인다.

옮기기, 순서 바꾸기, 글 고치기는 Cmd+Z로 되돌린다. 지운 것은 되돌릴 수 없어서 지우기 전에 한 번 묻는다.

### 메모와 참고 그림

빈 곳을 두 번 누르면 그 자리에 메모가 생긴다. 그림 파일을 빈 곳에 끌어다 놓거나 붙여넣으면 참고 그림이 된다. 오른쪽 아래 점을 끌어 크기를 바꾼다. 메모나 그림을 골라 Make scene을 누르면 마지막 씬 뒤에 새 씬으로 바뀐다. 여러 개를 골라 한꺼번에 바꿀 수도 있다.

## 스토리보드 만들기

1. 왼쪽 위 제목을 눌러 New storyboard를 고르고 영상 제목을 적는다. 첫 씬이 생기고 바로 글을 적을 수 있다.
2. 첫 줄에 화면에 보일 내용을 적고, Tab을 눌러 둘째 줄에 들릴 말(내레이션)을 적는다.
3. 그림을 카드에 끌어다 놓거나, 카드를 고르고 Cmd+V로 붙여넣는다. 이미 있으면 새 그림으로 바뀐다.
4. 그림 오른쪽 아래의 초를 눌러 길이를 고친다. 전체 길이는 왼쪽 위 제목 옆에 나온다.
5. Add scene으로 다음 씬을 더한다. 고른 씬이 있으면 그 뒤에, 없으면 맨 끝에 생긴다. 두 씬 사이에 넣으려면 선 가운데 점을 누른다.

글은 칸에서 나가면 저장된다. Esc를 누르면 고치던 내용을 버린다. 내레이션은 공백을 뺀 글자 수로 1초에 7자 안쪽이면 그 길이 안에 편하게 읽힌다.

영상을 몇 구간으로 나누고 싶으면 씬의 Details에서 Section에 이름을 적는다. 구간의 첫 씬 위에 그 이름이 보이고, 보드에서 바로 눌러 고칠 수 있다. 두 씬 사이로 옮긴 씬은 양쪽이 같은 구간이면 그 구간을 따라간다.

영상 전체의 핵심 메시지와 시청자는 메뉴의 About this video에 적는다. AI는 씬을 쓸 때 이 내용을 먼저 읽는다. 쇼츠처럼 세로로 만들 영상은 같은 곳의 Frame을 Vertical 9:16으로 바꾼다. Play 화면이 세로가 되고, 영상 생성 목록과 업로드 글도 세로 영상에 맞춰 나온다.

![가로로 계획해 양옆이 잘린 경우와 처음부터 세로로 계획한 경우](./images/vertical-board-why.jpg)

![Frame을 Vertical 9:16으로 바꾼 화면과 세로 재생 화면](./images/vertical-board.jpg)

## 씬 자세히 적기

카드를 고르고 Details를 누르거나 Enter를 누른다.

| 항목 | 쓰는 때 |
|---|---|
| 그림 | 한 곳을 누르면 핀이 꽂히고, 이어서 적는 댓글이 그 자리에 붙는다 |
| 댓글 | 이 씬에서 바꾸고 싶은 것. AI는 열린 댓글을 요청으로 읽는다 |
| Sheets in this scene | 이 씬에 나오는 인물, 소품, 장소, 효과. [시트로 모습 맞추기](#시트로-모습-맞추기)를 본다 |
| Shot, Camera move | 화면 크기와 카메라 움직임. 카드 맨 아래에 작게 보인다 |
| Text on screen | 화면에 띄울 자막. 미리보기에 나온다 |
| Sound effects | 한 줄에 하나씩. 카드 맨 아래 ♪ 옆에 보인다 |
| Status | Needs changes와 Approved만 카드에 표시가 붙는다. AI는 Approved 씬을 건드리지 않는다 |
| Music | 이 씬에 깔리는 음악. 곡이 시작하는 씬의 카드에만 제목이 보인다 |
| Keyframes | 씬 안의 특정 초에 할 카메라 움직임, 그림, 자막, 소리 |
| Production notes | AI나 가져온 파일이 채운 제작 메모. 채워진 것이 있을 때만 나온다 |

### 키프레임

Keyframes를 펼치고 씬 시작부터 지난 초를 적어 더한다. 같은 씬에서 한 시각에 하나만 둘 수 있고 씬이 끝나는 시각도 가능하다. 씬을 옮겨도 씬 안의 시간은 유지된다. 씬 길이를 줄일 때는 끝을 넘어가는 키프레임을 먼저 옮긴다.

예를 들어 주전자가 보이는 4초짜리 씬에서 1.5초에 컵 쪽으로 다가가게 하려면 다음처럼 요청한다.

> 주전자가 있는 씬의 1.5초 키프레임을 찾아 줘. 없으면 만들어 줘. 컵에 초점을 맞춰 1.2배로 확대하고 물 붓는 소리를 적어 줘. 나머지 자막과 이미지는 그대로 둬.

AI는 이 요청을 다음과 같은 명령으로 처리한다.

```bash
akbun-storyboard project_get id=1
akbun-storyboard keyframe_list scene_id=3
akbun-storyboard keyframe_add scene_id=3 at=1.5 zoom=1.2 x=0.4 y=0.6 sfx="물 붓는 소리"
akbun-storyboard keyframe_update id=7 easing=ease-in-out
```

번호는 예시다. 첫 명령에서 씬 ID를 확인하고, 수정할 때는 키프레임 ID를 사용한다. X와 Y는 왼쪽 위가 0, 오른쪽 아래가 1이다. 이 값과 확대 배율은 촬영·편집 지시다. 씬 길이를 줄일 때는 끝을 넘어가는 키프레임을 먼저 옮긴다.

키프레임과 원화는 0.3.0 이상에서 프로젝트 ZIP으로 보관한다. 이전 버전으로 같은 데이터 폴더를 열면 키프레임 이미지를 미사용으로 판단할 수 있다. 스킬용 `storyboard.json`에는 키프레임이 들어가지 않는다.

## 시트로 모습 맞추기

그림 AI는 같은 인물도 부를 때마다 조금씩 다르게 그리고, 보여 주지 않은 부분은 지어낸다. 시트는 이 둘을 줄이려고 참고 그림과 고정 외형을 모아 둔 곳이다. 맨 아래 막대에서 Sheets를 누르면 열린다.

왼쪽 목록은 Characters(캐릭터), Props(소품), Places(장소), Effects(효과)로 나뉜다. 종류 옆의 +를 누르면 새 시트가 생기고, 그 종류에 흔히 필요한 칸이 빈 채로 들어 있다. 이름 옆 숫자는 그린 칸과 전체 칸이다.

| 종류 | 처음에 있는 칸 |
|---|---|
| 캐릭터 | 얼굴 클로즈업, 전신 정면, 측면, 비스듬한 후면과 표정 다섯 개 |
| 소품 | 전체, 다른 각도, 전과 후 상태 |
| 장소 | 넓은 전경, 위에서 본 배치, 주요 지점 |
| 효과 | 약함, 보통, 심함 |

1. Fixed look에 언제나 같아야 하는 겉모습을 적는다. AI가 이 시트가 나오는 모든 그림의 프롬프트에 그대로 붙인다. Never에는 나오면 안 되는 것을 적는다.
2. 칸에 그림을 끌어다 놓거나, 칸을 눌러 파일을 고르거나, 마우스를 칸에 올리고 Cmd+V로 붙여넣는다. 그림이 있는 칸을 누르면 크게 보인다.
3. 칸 이름을 눌러 바꾸고, 줄 끝의 +로 칸을 더하고, 마우스를 올리면 나오는 휴지통으로 지운다. 그림이 있는 칸은 그림이 먼저 지워지고 빈 칸이 남는다.
4. Scenes에서 이 시트가 나오는 씬을 고른다. 씬의 Details에 있는 Sheets in this scene에서 골라도 같다.
5. 마음에 들면 상태를 Approved로 바꾼다. AI는 승인한 시트의 그림을 바꾸지 않는다.

점선 칸에는 Not drawn yet이라고 나온다. 씬에 뒷모습이 필요한데 시트에 뒷모습이 비어 있으면 AI가 지어낸다는 뜻이므로, 씬보다 그 칸을 먼저 그린다. 이 영상에 필요 없는 칸은 지워서 빈 칸이 할 일만 가리키게 한다.

앱은 그림을 만들지 않는다. AI에게 "선수 시트에서 빠진 칸을 그려 줘"나 "3번 씬을 시트에 맞춰 그려 줘"라고 말하면 AI가 그려서 칸이나 씬에 넣는다.

## AI와 함께 고치기

### 연결하기 (처음 한 번)

메뉴의 Connect AI를 연다. 명령이 준비됐는지, 어느 AI에 skill이 설치됐는지 보인다. Install skill을 누르면 Claude Code와 Codex 가운데 이 컴퓨터에 있는 쪽에 작업 지침이 들어간다. 그다음부터는 AI에게 말만 하면 된다. 별도 서버를 켜거나 설정 파일을 고칠 필요가 없고, 앱이 꺼져 있어도 AI는 같은 데이터를 고칠 수 있다.

같은 일을 터미널에서 할 때는 아래 명령을 쓴다.

```bash
akbun-storyboard skill install
```

터미널 명령을 쓸 수 없는 AI(Claude Desktop, Gemini 등)는 MCP로 연결한다. Connect AI의 "Agents without a shell (MCP)"을 펼치면 이 컴퓨터에 맞는 전체 경로가 들어간 설정이 나온다. 복사해서 그 앱의 MCP 설정에 넣고 앱을 다시 켠다. 설정은 아래와 같은 모양이다.

```json
{
  "mcpServers": {
    "akbun-storyboard": { "command": "/Users/me/.local/bin/akbun-storyboard", "args": ["mcp"] }
  }
}
```

### 댓글로 맡기기

1. 고치고 싶은 씬의 Details에 요청을 적는다. 예: "훅이 길다. 7초 안에 끝나게 줄여줘." 그림의 한 부분을 말하려면 그 자리를 먼저 누른다.
2. 보드 전체에 대한 요청은 오른쪽 위 댓글 아이콘을 눌러 적는다. 여기서 열린 댓글을 모두 보고 해당 씬으로 갈 수 있다.
3. AI에게 "akbun-storyboard에서 이 보드의 열린 댓글을 처리해줘"라고 말한다. Connect AI에 복사해서 쓸 문장이 있다.
4. AI가 고치는 대로 보드가 바뀌고, AI가 보여 주려는 씬이 있으면 화면이 그 씬으로 옮겨 간다. 처리한 댓글은 닫히고 무엇을 했는지 답이 달린다.

### 맡기기 좋은 요청

| 하고 싶은 일 | 이렇게 말한다 |
|---|---|
| 새 스토리보드 초안 | "akbun-storyboard에 'kubectl debug 입문' 프로젝트를 만들고 훅, 원리, 실습, 마무리 파트로 2분짜리 씬을 짜줘" |
| 대본 다듬기 | "3번 프로젝트의 내레이션을 씬 길이에 맞게 초당 7자 안으로 줄여줘" |
| 음악 목록 | "파트마다 배경음악 후보를 BGM으로 넣고 검색 키워드도 채워줘" |
| 검토만 받기 | "씬을 고치지 말고, 흐름상 어색한 씬마다 댓글로 의견만 남겨줘" |
| 캐릭터 시트 | "주인공 시트를 만들고, 씬을 읽어서 필요한 표정을 칸으로 넣어줘" |
| 스케치 확인 | "5번 씬 스케치를 보고 화면 설명과 맞는지 알려줘" |

### 보드 배치 맡기기

AI는 카드의 자리도 읽고 옮길 수 있다. 말한 카드만 움직이고 나머지는 제자리에 있으며, 재생 순서는 바뀌지 않는다.

| 하고 싶은 일 | 이렇게 말한다 |
|---|---|
| 구간별로 정리 | "이 보드를 구간마다 한 줄씩 다시 놓아줘" |
| 대안 비교 | "5번 씬 아래에 다른 안 세 개를 메모로 놓아줘" |
| 묶어서 옮기기 | "마무리 구간을 통째로 오른쪽으로 떼어 놓아줘" |
| 위치 찾기 | "주전자가 나오는 씬을 화면에 보여줘" |

AI가 바꾼 것은 Cmd+Z로 되돌릴 수 없다. 중요한 작업 전에는 Save as .zip으로 백업해 두고, 처음에는 "고치지 말고 댓글로 제안만" 같은 요청으로 시작하면 안전하다.

## 미리보기

Play를 누르면 고른 씬부터 각 씬의 길이대로 그림이 넘어간다. 내레이션은 아래에 자막으로, Text on screen과 키프레임 자막은 그림 위에 나온다. 키프레임의 확대와 초점도 그대로 움직인다. 소리는 나지 않는다. Space로 멈추고, 좌우 화살표로 씬을 넘기고, Esc로 닫으면 보던 씬이 골라져 있다.

## 저장하고 내보내기

모든 변경은 자동으로 저장된다. 여기서 말하는 저장은 백업하거나 다른 컴퓨터로 옮기려고 파일로 꺼내는 일이다. 앱에서는 Downloads 폴더에 저장되고, 같은 이름이 있으면 뒤에 번호가 붙는다.

| 메뉴 | 결과 |
|---|---|
| Save as .zip | 글과 그림, 시트, 카드 위치, 댓글까지 모두 담은 파일 하나 |
| Open a .zip | 새 보드로 열린다. 기존 보드를 덮어쓰지 않는다 |
| Copy board for AI | 보드 전체를 Markdown으로 복사한다. 웹 AI 채팅창에 붙여 넣을 때 쓴다 |
| Export and import > Whole board (Markdown) | 위와 같은 내용을 파일로 |
| Export and import > Narration script | 시각과 내레이션만. 너무 빠른 씬에는 `fast`가 붙는다. 녹음할 때 쓴다 |
| Export and import > Shot list (CSV) | 씬마다 한 줄. 스프레드시트로 촬영 순서를 짤 때 쓴다 |
| Export and import > Video generation list | 씬마다 길이, 프롬프트, 첫 프레임 그림, 시트의 고정 외형. 영상 생성 모델에 넘길 때 쓴다. 프롬프트나 첫 프레임이 없는 씬은 맨 위에 나온다 |
| Export and import > YouTube upload text | 업로드할 때 붙여 넣을 제목과 설명. 파트가 셋 이상이고 모두 10초 이상이면 설명 끝에 챕터가 붙는다. 세로 영상은 3분 안이면 쇼츠라서 챕터를 빼고, 3분을 넘으면 몇 초를 줄여야 하는지 적는다 |
| Export and import > storyboard.json with sketches | akbun-youtube-storyboard 스킬 형식으로 내보낸다 |
| Export and import > Import storyboard.json | 스킬이 만든 파일과 옆의 `sketches/cut_NN.png`를 새 보드로 가져온다 |

storyboard.json에는 시트, 댓글, 상태, 메모, 카드 위치, 키프레임, 효과음 항목이 들어가지 않는다. 이것까지 보관하려면 zip을 쓴다. 시트가 든 zip은 0.5.0 이상에서만 열린다. 옛 버전이 시트를 조용히 빼고 여는 일을 막기 위해서다. 1GB를 넘는 zip은 화면에서 열 수 없으니 명령을 쓴다.

zip으로 저장하는 명령이다.

```bash
akbun-storyboard project_save id=1 path=/Users/me/Backups/my-video.zip
```

zip을 새 보드로 여는 명령이다.

```bash
akbun-storyboard project_load path=/Users/me/Backups/my-video.zip
```

## 아이패드에서 그림 올리기

같은 Wi-Fi에 있는 아이패드의 브라우저로 보드를 열어 사진을 찍거나 그림을 고를 수 있다.

1. 컴퓨터 터미널에서 아래 명령을 실행한다. 앱이 4780 포트를 쓰고 있으므로 다른 포트를 준다.

```bash
akbun-storyboard serve --host 0.0.0.0 --port 4790
```

2. 터미널에 나온 `http://192.168.0.12:4790/?t=…` 주소 전체를 아이패드에서 연다.
3. 씬을 누르고 Add picture를 누른다. 컴퓨터 화면에도 2초 안에 나타난다.

`t=` 뒤의 값은 이번 실행에만 쓰는 비밀 토큰이다. 로그인이 없으니 믿을 수 있는 네트워크에서만 쓰고, 끝나면 Ctrl+C로 끈다.

## 디스크 용량

메뉴의 Storage에서 글과 그림의 크기, 보드별 크기를 본다. 그림을 바꾸거나 씬과 보드를 지우면 쓰지 않게 된 파일은 자동으로 지워진다. 어디에도 붙이지 않은 그림이 남았으면 Delete unused로 지운다. 올린 지 1분이 지나지 않은 그림은 남긴다.

Picture folder에 새 폴더의 전체 경로를 적고 Move pictures를 누르면 기존 그림이 모두 옮겨진다. 외장 디스크로 옮긴 뒤 그 디스크를 빼면 그림이 보이지 않지만, 다시 연결하면 돌아온다.

## CLI 빠른 참조

앱을 켜지 않아도 터미널에서 모든 작업을 할 수 있다. 결과는 JSON으로 나온다. 명령은 `akbun-storyboard <작업 이름>` 뒤에 `키=값`을 이어 쓰는 형식이다. 숫자, null, 배열처럼 JSON으로 읽히는 값은 그대로 쓰이고, 나머지는 글자로 쓰인다. 띄어쓰기가 있는 값은 따옴표로 감싼다.

전체 작업 목록과 각 작업이 받는 값은 아래 명령으로 본다.

```bash
akbun-storyboard ops
```

자주 쓰는 명령은 아래 표와 같다.

| 하고 싶은 일 | 명령 |
|---|---|
| 프로젝트 목록 | `akbun-storyboard project_list` |
| 프로젝트 전체 보기 | `akbun-storyboard project_get id=1` |
| 씬 내레이션 고치기 | `akbun-storyboard scene_update id=12 narration="새 문장" dur=4.5` |
| 씬 추가(12번 씬 뒤) | `akbun-storyboard scene_add project_id=1 part=hook after_id=12 dur=5` |
| 씬 순서 바꾸기(맨 앞으로) | `akbun-storyboard scene_move id=12 after_id=null` |
| 이미지 붙이기 | `akbun-storyboard media_add path=/abs/sketch.png project_id=1` 다음 `akbun-storyboard scene_update id=12 media_id=<받은 id>` |
| 열린 댓글 보기 | `akbun-storyboard comment_list project_id=1 open_only=true` |
| 효과음 추가 | `akbun-storyboard music_add project_id=1 type=sfx key=whoosh from_scene=5 to_scene=5` |
| 시트 만들기 | `akbun-storyboard sheet_add project_id=1 type=character name="선수" look="red vest, blue poles"` (prop, place, effect도 가능) |
| 시트와 빠진 칸 보기 | `akbun-storyboard sheet_list project_id=1` |
| 칸에 그림 넣기 | `akbun-storyboard cell_update id=5 media_id=<받은 id>` |
| 시트를 씬에 연결 | `akbun-storyboard sheet_link id=2 'scene_ids=[12,13]'` (빼기는 `sheet_unlink`) |
| 씬을 그릴 때 필요한 것 한 번에 읽기 | `akbun-storyboard scene_brief scene_id=12` |
| 카드 위치 읽기 | `akbun-storyboard board_get project_id=1` |
| 카드 하나 옮기기 | `akbun-storyboard scene_update id=12 x=800 y=440` (메모는 `idea_update`) |
| 여러 카드 옮기기 | `akbun-storyboard board_arrange project_id=1 'items=[{"type":"scene","id":12,"x":0,"y":880}]'` |
| 원하는 자리에 메모 놓기 | `akbun-storyboard idea_add project_id=1 body="다른 안" x=800 y=800` |
| 앱 화면에 씬 보여 주기 | `akbun-storyboard board_show project_id=1 scene_id=12` (메모는 `idea_id`, 시트는 `sheet_id`) |
| 카드를 자동 배치로 되돌리기 | `akbun-storyboard board_arrange project_id=1` |
| 용량 확인 | `akbun-storyboard storage_info` |
| 보드 전체 추출 | `akbun-storyboard project_render id=1 format=markdown` (narration, csv, video, youtube도 가능) |

`id`는 씬의 고유 번호이고, 화면에 보이는 Scene 번호(순서)와 다르다. `project_get` 결과에서 각 씬의 `id`와 `number`를 함께 볼 수 있다.

값이 복잡하면 JSON 한 덩어리로 넘겨도 된다.

```bash
akbun-storyboard comment_add '{"project_id":1,"scene_id":12,"author":"me","body":"여기 BGM을 낮춰줘"}'
```

## 키보드와 마우스

| 동작 | 하는 일 |
|---|---|
| 빈 곳 끌기, 휠 | 보드 이동 |
| 휠 버튼을 누른 채 위아래로 끌기, 누른 채 휠 | 마우스 자리를 중심으로 확대와 축소 |
| Cmd+휠, 두 손가락 벌리기 | 마우스 자리를 중심으로 확대와 축소 |
| Space | 고른 카드를 화면 가운데로. 고른 것이 없으면 보드 전체 보기 |
| Cmd+`=`, Cmd+`-`, Cmd+`0` | 확대, 축소, 100% |
| 빈 곳 두 번 누르기 | 메모 만들기 |
| 고른 카드의 글 누르기 | 그 자리에서 고치기. Tab으로 다음 줄, Cmd+Enter로 마치기, Esc로 버리기 |
| Shift+누르기, Shift+빈 곳 끌기 | 여러 개 고르기 |
| ← → | 이전 씬, 다음 씬 |
| Enter | 고른 씬의 Details |
| Delete | 고른 카드 지우기 |
| Cmd+Z | 되돌리기 |
| Cmd+V (그림) | Sheets에서는 마우스를 올린 칸의 그림. 보드에서는 고른 카드나 키프레임의 그림. 고른 것이 없으면 새 참고 그림 |
| Esc | 패널 닫기, 선택 해제 |

화면은 시스템의 라이트·다크 모드를 따른다. 글을 고치는 동안 AI의 변경이 들어와도 고치던 칸은 덮어써지지 않는다.

## 문제 해결

| 증상 | 원인과 해결 |
|---|---|
| "확인되지 않은 개발자" 또는 "손상되었다"는 경고로 앱이 안 열림 | 설치의 `xattr -cr` 명령을 한 번 실행한다 |
| Connect AI에 Command missing이 나옴 | 앱이 Applications 폴더에 있는지 확인하고 한 번 다시 연다. dmg 안에서 바로 열면 명령을 설치하지 않는다 |
| 명령은 있는데 터미널에서 못 찾음 | `~/.local/bin`이 PATH에 없다. 설치의 `export PATH` 줄을 더한다 |
| AI가 고쳤다는데 화면이 그대로 | 서로 다른 데이터 폴더를 보고 있을 수 있다. `akbun-storyboard storage_info`의 폴더와 Storage 아래 Data folder를 비교한다 |
| 예전 명령의 `media_gc`가 `FOREIGN KEY constraint failed`로 멈춤 | 시트를 모르는 0.4.0 이전 버전이 시트 그림을 지우려다 막힌 것이다. 그림은 그대로 있다. 예전 실행 파일을 지운다 |
| AI가 새 명령을 모른다고 함 | `which -a akbun-storyboard`로 예전 실행 파일이 남아 있는지 확인하고 지운다 |
| Claude Desktop에 도구가 안 보임 | 설정 파일의 `command`가 전체 경로인지 확인하고 앱을 완전히 종료한 뒤 다시 연다 |
| `bind 127.0.0.1:4780` 오류로 `serve`가 안 뜸 | 앱이나 다른 서버가 포트를 쓰고 있다. `--port 4790`처럼 다른 포트를 준다 |
| 아이패드에서 `open the URL printed by…`가 뜸 | 토큰이 빠졌거나 서버를 다시 켜서 바뀌었다. 터미널에 새로 나온 주소 전체를 연다 |
| 아이패드에서 아예 접속이 안 됨 | 같은 Wi-Fi인지, `--host 0.0.0.0`으로 켰는지 확인한다. macOS 방화벽이 물으면 허용한다 |
| 그림이 거부됨 | png, jpg, gif, webp, heic만 받는다. 확장자가 아니라 파일 내용으로 판단한다 |
| 그림이 깨져 보임 | 그림 폴더가 있는 외장 디스크가 빠졌을 수 있다. Storage에서 경로를 확인한다 |
