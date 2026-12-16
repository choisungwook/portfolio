# 4. 3D 자료로 실행 과정 따라가기

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 시나리오 2와 3의 쿼리가 B+Tree를 읽는 과정을 단계별로 재생 |
| 쓰는 도구 | 브라우저, [`viz/index.html`](../viz/index.html)(three.js 0.170.0) |
| 입력 | 시나리오 2와 3의 실측값 |
| 작업 | 1. 자료 열기, 2. 장면 8개를 순서대로 재생 |
| 달성할 것 | "hint가 어느 단계에 개입하고, 그 결과 어느 트리의 어느 범위가 읽히는가"를 그림으로 설명할 수 있는 상태 |

## 숫자로 본 차이를 읽는 범위의 차이로 다시 본다

시나리오 2와 3은 실행 시간과 page 수로 차이를 보여 줍니다. 이 자료는 같은 쿼리를 B+Tree 위에서 재생해, 그 숫자가 "읽은 상자의 개수"로 보이게 합니다. 화면의 카운터와 막대는 애니메이션이 계산한 값이 아니라 문서에 적은 실측값입니다.

![USE INDEX 장면: PRIMARY와 idx_created_at 두 B+Tree, optimizer, 실측 카운터](../imgs/viz-use-index.png)

화면에서 지켜야 할 축척은 하나입니다. 파란 PRIMARY는 leaf 상자가 64개이고 주황 secondary index는 4개입니다. leaf page 수의 비율인 35,719 대 2,278(약 16:1)을 그대로 옮겼고, 상자 하나가 약 560 page입니다. 트리의 높이와 internal page 수는 설명을 위해 단순화했습니다.

## 컴포넌트 역할

| 화면 요소 | 뜻 |
| --- | --- |
| 파란 트리 | PRIMARY(clustered index) |
| 주황, 보라 트리 | secondary index |
| 보라색 상자 | Optimizer. 선이 이어진 트리가 후보 |
| 빨간 상자 | 읽고 버린 page |
| 초록 상자 | 결과에 쓰인 page |
| 흐려진 트리 | hint나 optimizer의 선택으로 후보에서 빠진 인덱스 |
| 오른쪽 아래 패널 | 읽은 행, 디스크에서 읽은 page, 실행 시간의 실측값과 비교 막대 |

## 실습

### 1. 자료 열기

`viz/index.html`은 파일 하나로 동작하므로 브라우저로 직접 엽니다. three.js는 `cdn.jsdelivr.net`에서 불러오므로 인터넷 연결이 필요합니다. MySQL 컨테이너는 떠 있지 않아도 됩니다.

```bash
open viz/index.html
```

파일을 직접 열 수 없는 환경이면 정적 서버로 띄우고 `http://localhost:18080`에 접속합니다.

```bash
python3 -m http.server 18080 -d viz
```

### 2. 장면 8개를 순서대로 재생

위쪽 탭이 장면이고, 왼쪽 패널의 **다음 ▶** 버튼이 한 단계씩 진행합니다. 키보드 좌우 화살표로도 넘어갑니다. 마우스 드래그로 회전하고 휠로 확대하며, 상자를 클릭하면 그 요소의 설명이 뜹니다. 주소 뒤에 `?scene=5`처럼 붙이면 그 장면에서 시작합니다.

| 장면 | 내용 | 대응 문서 |
| --- | --- | --- |
| 1. 쿼리가 지나는 길 | Client에서 Disk까지 여섯 층과 hint가 개입하는 위치 | [기능 지도](./1-feature-map.md) |
| 2. 인덱스 두 종류 | PRIMARY와 secondary index의 크기 차이, PRIMARY 재조회 | [기능 지도](./1-feature-map.md) |
| 3. Optimizer 내부 | `optimizer_trace`의 순서대로 후보 수집, 비용 추정, 접근 경로 선택, `ORDER BY`·`LIMIT` 재검토에서 계획이 뒤집히는 과정 | [시나리오 2](./2-use-index-hint.md) 6단계 |
| 4. hint 없이 실행 | PRIMARY를 앞에서부터 199만 행 읽는 과정 | [시나리오 2](./2-use-index-hint.md) 1~2단계 |
| 5. USE INDEX | `idx_created_at` range scan, PRIMARY 조회, filesort | [시나리오 2](./2-use-index-hint.md) 3단계 |
| 6. COUNT(*) | 작은 트리를 세는 경우와 `USE INDEX (PRIMARY)` | [시나리오 3](./3-count-use-index.md) 1~2단계 |
| 7. 복사된 hint | 맞는 인덱스가 후보에서 빠져 풀 스캔이 되는 과정 | [시나리오 3](./3-count-use-index.md) 3단계 |
| 8. 계획 고정 | buffer pool 상태로 계획이 바뀌고 hint로 고정하는 과정 | [시나리오 3](./3-count-use-index.md) 4~5단계 |

장면 3은 B+Tree 대신 optimizer의 단계를 다섯 개의 받침대로 보여 주고, 막대 위의 숫자는 `optimizer_trace`가 기록한 비용입니다. PRIMARY 순서 스캔의 10.6과 2,719행만 trace에 없어 `EXPLAIN ANALYZE`의 값을 썼습니다. 장면 4와 5를 이어서 보면 같은 쿼리에서 빨간 상자 63개와 초록 상자 1개가 대비됩니다. 장면 6은 같은 `COUNT(*)`가 상자 4개를 읽는 경우와 64개를 읽는 경우를 한 화면에서 차례로 보여 줍니다.

## 부록. 실무에서 얻는 것

실행 계획을 설명할 때 "인덱스를 탄다"는 말은 정보가 부족합니다. 이 자료의 장면은 모두 "어느 트리를, 어디서부터, 어디까지 읽고, PRIMARY를 다시 조회하는가"의 네 가지로 구성됩니다. `EXPLAIN`의 `key`, `type`, `rows`, `Extra`가 이 네 가지에 각각 대응하므로, 낯선 쿼리의 `EXPLAIN`을 읽을 때도 같은 순서로 그림을 그려 보면 비용이 어디서 나오는지 보입니다.
