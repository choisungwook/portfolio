# 0.6.0 (2026-12-22)

## 바뀐 것

- Export and import에 Video generation list가 생겼다. 영상 생성 모델에 넘길 것만 씬마다 적는다. 길이, 프롬프트, 첫 프레임 그림 경로, 그 씬에 나오는 시트의 고정 외형이다. 프롬프트나 첫 프레임이 아직 없는 씬 번호는 맨 위에 모아서 보여 준다.
- Export and import에 YouTube upload text가 생겼다. 제목과 설명을 붙여 넣기 좋게 내보내고, 설명 끝에는 파트 이름과 시작 시각으로 만든 챕터가 붙는다.
- 두 가지 모두 `project_render`의 `format=video`, `format=youtube`로 CLI와 MCP에서 똑같이 쓸 수 있다.

## 알아 둘 것

- 챕터는 YouTube가 실제로 보여 주는 조건일 때만 넣는다. 파트가 셋 미만이거나 10초보다 짧은 파트가 있으면 챕터를 빼고 그 이유를 한 줄로 적는다.
- 제목과 설명에서 `<`와 `>`는 빠진다. YouTube가 받지 않는 글자다.
