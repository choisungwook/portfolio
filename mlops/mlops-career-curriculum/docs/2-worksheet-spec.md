# 학습지 HTML 형식: three.js 입체도면과 동작 애니메이션

## 왜 3D 입체도면인가

이 커리큘럼에서 다루는 대상은 대부분 층으로 쌓인 구조다. GPU가 Pod에 보이기까지 드라이버, 컨테이너 런타임, device plugin, kubelet을 차례로 지나고, 요청 하나도 gateway, 엔진의 스케줄러, KV cache 블록을 지나 토큰이 된다. 평면 다이어그램으로 그리면 층의 앞뒤 관계와 "어느 층 안에 무엇이 들어 있는가"가 화살표 몇 개로 줄어든다. 건축 입체도면처럼 외피를 걷어내고 단면을 잘라 볼 수 있으면, 장애가 났을 때 어느 층을 열어 봐야 하는지가 머릿속에 공간으로 남는다.

정적인 구조만으로는 부족한 주제도 있다. continuous batching이나 PagedAttention은 구조보다 시간에 따라 무엇이 움직이는지가 핵심이다. 그래서 학습지는 입체도면과 동작 애니메이션을 함께 담는다.

## 파일 구조

학습지는 주차마다 HTML 한 장이고, 허브 한 장이 전체 로드맵에서 각 주차로 연결한다. 빌드 단계 없이 정적 파일만으로 동작한다.

```text
worksheets/
├── index.html          # 허브: 26주 로드맵과 진행 상태
├── w01-gpu-to-container.html
├── w02-device-plugin.html
├── ...
└── lib/                # 학습지가 공유하는 ES module
    ├── scene.js        # renderer, camera, 조명, OrbitControls 초기화
    ├── layers.js       # 층 색 규칙, 분해(exploded view)와 단면(clipping)
    ├── timeline.js     # 단계별 애니메이션 재생
    ├── panel.js        # 부품 클릭 시 설명 패널
    └── notes.js        # 측정 기록과 내 말로 정리의 localStorage 저장
```

ES module은 `file://`로 열면 브라우저가 상대 경로 import를 막는다. 로컬에서는 정적 서버로 연다.

로컬에서 학습지를 여는 명령이다.

```bash
cd mlops/mlops-career-curriculum/worksheets
python3 -m http.server 8000
```

## 학습지 한 장의 구성

학습지는 [커리큘럼](1-curriculum.md)의 주차 흐름을 그대로 화면 순서로 옮긴다.

| 순서 | 영역 | 내용 |
|---|---|---|
| 1 | 원리 질문 | 그 주의 질문 하나. 답은 쓰지 않는다 |
| 2 | 3D 입체도면 | 회전, 확대, 분해, 단면, 부품 클릭 설명 |
| 3 | 동작 애니메이션 | 단계별 재생. 단계마다 한 문장 캡션 |
| 4 | 가설 | 핸즈온 전에 예상 수치나 결과를 적는 입력 칸 |
| 5 | 핸즈온 | 실행 명령과 실습 환경 표기(RTX 5060 / RunPod). 상세 절차는 그 주의 docs 문서로 링크 |
| 6 | 측정 기록 | 주차별로 정해 둔 지표 표. 가설과 나란히 보여 차이가 드러나게 한다 |
| 7 | 내 말로 정리 | 자유 서술 칸 |
| 8 | 공고 연결 | 이 주차가 대응하는 공고 항목과 이력서에 쓸 한 줄 |

## 3D 표현 규칙

층의 색은 모든 학습지에서 같게 쓴다. 주차가 바뀌어도 같은 색이 같은 층을 뜻해야 26장이 하나의 지도로 이어진다.

| 층 | 예 |
|---|---|
| 하드웨어 | GPU 칩, SM, VRAM, PCIe, NVLink |
| 커널·드라이버 | NVIDIA 커널 모듈, 디바이스 노드 |
| 컨테이너 런타임 | containerd, NVIDIA Container Toolkit, CDI |
| Kubernetes | kubelet, device plugin, scheduler, Kueue, KEDA |
| 서빙 엔진 | vLLM scheduler, KV cache 블록, Triton backend |
| 플랫폼 서비스 | gateway, 관측 스택, Argo CD |

조작은 네 가지를 기본으로 제공한다. 마우스 드래그로 회전하고 휠로 확대하는 OrbitControls, 층 사이 간격을 벌려 내부를 드러내는 분해 슬라이더, 평면으로 잘라 단면을 보여주는 clipping plane, 그리고 부품을 클릭하면 이름과 역할과 관련 명령어가 나오는 설명 패널이다. 층마다 켜고 끄는 토글도 둔다.

동작 애니메이션은 자동 재생보다 단계 재생을 기본으로 한다. "다음 단계"를 눌러야 진행되고, 단계마다 지금 무엇이 왜 움직이는지 캡션이 붙는다. 이해하지 못한 단계에서 멈추고 도면을 돌려 볼 수 있어야 하기 때문이다.

## 기술 규칙

- three.js는 CDN에서 `importmap`으로 불러오고 버전을 고정한다. 라이브러리 파일을 저장소에 넣으면 push 전 용량 검사(1.5MB)에 걸린다.
- 측정 기록과 정리 내용은 `localStorage`에 `mlops-curriculum:wNN:<필드>` 키로 저장한다. 브라우저를 바꾸면 사라지므로, Markdown으로 내보내는 버튼을 두고 그 내용을 그 주의 docs 문서에 옮긴다.
- 3D 모델은 외부 모델 파일 없이 three.js의 기본 도형(Box, Cylinder, Plane)과 텍스트 라벨로 만든다. 장식보다 층의 관계가 보이는 것이 우선이다.
- 공개 저장소이므로 실습에 쓴 개인 장비, 계정, 내부 주소는 학습지에 넣지 않는다. 환경은 "RTX 5060"과 "RunPod"처럼 커리큘럼이 정한 이름으로만 쓴다.
