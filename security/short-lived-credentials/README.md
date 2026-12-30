# 영구 자격증명을 단기 토큰으로 바꾸기

저장해 둔 키를 쓰는 대신, 필요할 때 신원을 증명하고 만료가 있는 토큰을 받는 원리를 이론, 로그 실습, 시각화로 정리합니다.

## 문서

| 문서 | 내용 |
| --- | --- |
| [1-concept.md](docs/1-concept.md) | 모든 단기 토큰에 공통인 다섯 단계, 유출됐을 때의 차이 |
| [2-protocols.md](docs/2-protocols.md) | OAuth, OIDC, JWT, SAML, SigV4가 각각 맡는 자리 |
| [3-services.md](docs/3-services.md) | `aws login`, `GITHUB_TOKEN`, OIDC, GitHub App, CodeBuild의 시퀀스 |
| [4-components.md](docs/4-components.md) | 필요한 컴포넌트와 인프라, 주의사항, 전환 순서 |
| [setup.md](docs/setup.md) | 로컬 실습 준비와 정리 |
| [5-handson-log.md](docs/5-handson-log.md) | 발급, 거절, 만료, 탈취를 로그로 보는 로컬 실습 |
| [6-handson-cloud.md](docs/6-handson-cloud.md) | AWS와 GitHub에서 같은 로그를 찾는 방법 |
| [7-video.md](docs/7-video.md) | 영상 콘셉트, 비주얼 스타일, 장면별 대본 |

## 코드

| 경로 | 내용 |
| --- | --- |
| [viz/index.html](viz/index.html) | 단계별 시각화. 브라우저로 바로 엽니다 |
| [lab/run.py](lab/run.py) | 로컬 실습 실행 파일 |
| [examples/](examples/) | GitHub Actions workflow 예시 |
| [results/lab-all.txt](results/lab-all.txt) | 로컬 실습 전체 출력 |
