# 4. 3D 자료로 실행 과정 따라가기

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 시나리오 2와 3의 쿼리가 B+Tree를 읽는 과정을 단계별로 3D 재생 |
| 사용 도구 | 브라우저, [`viz/index.html`](../viz/index.html) (three.js 0.170.0) |
| 입력 | 시나리오 2와 3의 실측값 |
| 작업 | 1. 자료 열기, 2. 장면 8개를 순서대로 재생 |
| 달성할 것 | "hint가 어느 실행 단계에 개입하고, 그 결과 어느 B+Tree의 어느 범위가 읽히는가"를 구조적으로 설명할 수 있는 상태 |

## 수치 차이를 B+Tree 탐색 범위로 확인하기

시나리오 2와 3에서는 실행 시간과 page 수라는 수치로 성능 차이를 확인했습니다. 이 3D 자료는 같은 쿼리가 B+Tree 위에서 어느 범위를 읽는지 시각적으로 재생합니다. 화면 오른쪽 아래에 표시되는 카운터와 비교 막대는 애니메이션이 임의로 계산한 값이 아니라, 앞선 문서에서 실측한 실제 데이터를 그대로 반영합니다.

![USE INDEX 장면: PRIMARY와 idx_created_at 두 B+Tree, optimizer, 실측 카운터](../imgs/viz-use-index.png)

화면에서 눈여겨볼 축척은 leaf page 수의 비율입니다. 파란색 PRIMARY 트리의 leaf 블록은 64개이고, 주황색 secondary index 트리의 leaf 블록은 4개입니다. 실제 leaf page 비율인 35,719 대 2,278(약 16:1)을 그대로 옮겼으며, 화면의 블록 하나가 약 560 page에 해당합니다. 트리의 전체 높이와 중간 internal page 수는 탐색 흐름에 집중할 수 있도록 단순화했습니다.

## 화면 요소 구성

| 화면 요소 | 의미 |
| --- | --- |
| 파란색 트리 | PRIMARY (clustered index) |
| 주황색·보라색 트리 | secondary index |
| 보라색 노드 | Optimizer. 선으로 연결된 트리가 현재 실행 계획의 후보 인덱스 |
| 빨간색 블록 | 조건에 맞지 않아 읽고 버린 leaf page 구간 |
| 초록색 블록 | 최종 결과 생성에 사용된 leaf page 구간 |
| 흐려진 트리 | index hint나 optimizer 판단으로 후보에서 제외된 인덱스 |
| 오른쪽 아래 패널 | 읽은 행 수, 디스크에서 읽은 page 수, 실행 시간의 실측값과 비교 막대 |

## 실습

### 1. 자료 열기

`viz/index.html`은 단일 HTML 파일로 구성되어 있으므로 브라우저에서 바로 열 수 있습니다. three.js 라이브러리를 `cdn.jsdelivr.net`에서 불러오므로 인터넷 연결이 필요하며, MySQL 컨테이너는 실행 중이지 않아도 됩니다.

```bash
open viz/index.html
```

보안 정책 등으로 로컬 HTML 파일을 직접 열 수 없는 환경이라면, 간단한 정적 서버를 띄운 뒤 브라우저에서 `http://localhost:18080`에 접속합니다.

```bash
python3 -m http.server 18080 -d viz
```

### 2. 장면 8개 순서대로 재생

상단 탭에서 장면을 선택하고, 왼쪽 패널의 **다음 ▶** 버튼을 눌러 단계별로 진행합니다. 키보드 좌우 화살표로도 이동할 수 있으며, 마우스 드래그로 시점을 회전하고 휠로 확대·축소할 수 있습니다. 3D 화면의 요소를 클릭하면 해당 구성 요소의 설명이 표시됩니다. URL 뒤에 `?scene=5`처럼 쿼리 파라미터를 붙이면 원하는 장면에서 바로 시작합니다.

| 장면 | 내용 | 대응 문서 |
| --- | --- | --- |
| 1. 쿼리가 지나는 길 | Client에서 Disk까지 여섯 계층과 index hint가 개입하는 위치 | [기능 지도](./1-feature-map.md) |
| 2. 인덱스 두 종류 | PRIMARY와 secondary index의 크기 차이, PK lookup 과정 | [기능 지도](./1-feature-map.md) |
| 3. Optimizer 내부 | `optimizer_trace` 순서대로 후보 수집, 비용 추정, 접근 경로 선택, `ORDER BY`·`LIMIT` 재검토에서 계획이 뒤집히는 과정 | [시나리오 2](./2-use-index-hint.md) 6단계 |
| 4. hint 없이 실행 | PRIMARY를 앞에서부터 199만 행 이상 읽고 버리는 과정 | [시나리오 2](./2-use-index-hint.md) 1~2단계 |
| 5. USE INDEX | `idx_created_at` range scan, PRIMARY 조회(PK lookup), `filesort` | [시나리오 2](./2-use-index-hint.md) 3단계 |
| 6. COUNT(*) | 가장 작은 secondary index를 순회하는 경우와 `USE INDEX (PRIMARY)` 비교 | [시나리오 3](./3-count-use-index.md) 1~2단계 |
| 7. 복사된 hint | 조건 컬럼이 없는 인덱스를 지정해 PRIMARY 풀 스캔이 발생하는 과정 | [시나리오 3](./3-count-use-index.md) 3단계 |
| 8. 계획 고정 | buffer pool 상태에 따라 계획이 바뀌는 현상과 hint로 고정하는 과정 | [시나리오 3](./3-count-use-index.md) 4~5단계 |

장면 3은 B+Tree 대신 optimizer의 의사결정 단계를 다섯 구역으로 나누어 보여 주며, 막대 위의 숫자는 `optimizer_trace`에 기록된 실제 추정 비용입니다. PRIMARY 순서 스캔의 추정 비용 10.6과 2,719행은 trace에 직접 기록되지 않아 `EXPLAIN ANALYZE`의 값을 사용했습니다. 장면 4와 5를 연속으로 재생하면 같은 쿼리에서 빨간색 블록 63개와 초록색 블록 1개의 극명한 대비를 확인할 수 있고, 장면 6에서는 같은 `COUNT(*)` 쿼리가 블록 4개를 읽는 경우와 64개를 읽는 경우를 한 화면에서 차례로 비교할 수 있습니다.

## 부록. 실무 적용 기준

실무에서 쿼리 실행 계획을 논의할 때 단순히 "인덱스를 탄다"는 표현만으로는 비용을 판단할 수 없습니다. 이 자료의 모든 장면은 결국 다음 네 가지 질문으로 구성됩니다.

1. 어느 B+Tree 인덱스를 선택했는가 (`EXPLAIN`의 `key`)
2. 그 트리를 어떤 방식으로 탐색하는가 (`type`: `ref`, `range`, `index`, `ALL`)
3. 어느 범위에서 몇 행을 읽는가 (`rows` 및 실제 `Handler_read_*`)
4. PRIMARY를 다시 조회하거나 별도 정렬이 필요한가 (`Extra`: `Using index`, `Using filesort` 등)

낯선 쿼리의 `EXPLAIN`을 분석할 때도 이 네 가지 항목을 순서대로 짚어 보면, 실제 디스크 I/O와 CPU 비용이 어느 지점에서 발생하는지 정확히 파악할 수 있습니다.
