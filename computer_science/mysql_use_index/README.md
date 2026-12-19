# MySQL USE INDEX 핸즈온

MySQL 8.4에서 `USE INDEX`를 어떻게 쓰는지, 쓰기 전과 후에 성능이 얼마나 달라지는지, 그리고 잘못 쓰거나 남용하면 무엇을 잃는지를 200만 행 테이블로 실측하는 학습 가이드입니다. 데이터베이스 내부 동작을 깊이 다뤄 보지 않은 소프트웨어 엔지니어를 대상으로, 결과를 "디스크에서 읽은 page 수"로 비교합니다.

## 한눈에 보기

`USE INDEX`는 `FROM` 절의 테이블 이름 뒤에 붙여 optimizer가 고를 수 있는 인덱스 후보를 줄이는 문법입니다.

`USE INDEX`를 붙인 쿼리의 기본 형태는 다음과 같습니다.

```sql
SELECT id, customer_id, amount, created_at
FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00'
ORDER BY id LIMIT 10;
```

optimizer가 데이터 분포를 몰라 틀린 인덱스를 고를 때 쓰고, 이 실습에서는 같은 쿼리가 1,152.3ms·35,631 page에서 27.3ms·165 page로 줄어듭니다. 하지만 hint는 붙인 시점의 데이터 분포에 대한 판단을 SQL에 고정하는 장치라서, 조건이나 스키마가 바뀌면 그대로 손해가 됩니다.

| 잘못 쓰거나 남용한 경우 | 결과 | 문서 |
| --- | --- | --- |
| 조건이 넓어졌는데 hint가 그대로 남음 | hint 없이 4.9ms인 쿼리가 518.0ms (106배 느림) | [2. 4단계](./docs/2-use-index-hint.md#4-조건이-넓어졌는데-hint가-남은-경우-측정) |
| 같은 경우에 `FORCE INDEX`로 강제 | 1,816.6ms (370배 느림) | [2. 4단계](./docs/2-use-index-hint.md#4-조건이-넓어졌는데-hint가-남은-경우-측정) |
| hint로 지정한 인덱스의 이름이 바뀜 | `ERROR 1176`으로 쿼리 실패 | [2. 5단계](./docs/2-use-index-hint.md#5-인덱스-이름이-바뀐-경우-확인) |
| `COUNT(*)`에 `USE INDEX (PRIMARY)` | 결과는 같고 1.8배 느림, 매번 26,000여 page 재읽기 | [3. 2단계](./docs/3-count-use-index.md#2-hint별-cold와-warm-측정) |
| 목록 조회 쿼리의 hint가 `COUNT(*)`에 복사됨 | 2.2ms에서 949.2ms (430배 느림), 경고 없음 | [3. 3단계](./docs/3-count-use-index.md#3-다른-쿼리의-hint가-count-쿼리에-따라온-경우-측정) |

## 1분 실습으로 실행 계획 확인하기

[EXPLAIN ANALYZE 1분 실습](./docs/explain-analyze.md)에서 힌트 전후의 SQL을 한 번에 실행합니다. 같은 10건을 반환하는데 스캔 단계에서 실제로 읽은 행 수와 실행 시간이 어떻게 달라지는지 확인합니다.

## 10분 실습으로 날짜와 실행 경로 비교하기

같은 주문 10건을 반환할 때 MySQL이 몇 행을 확인하고 몇 페이지를 읽어 왔는지 비교합니다. Docker 이미지 다운로드와 최초 주문 200만 건 생성은 환경에 따라 오래 걸릴 수 있습니다. 준비가 늦어지면 [측정 원본](./results/measurements.txt)과 시뮬레이션으로 먼저 비교하세요.

**0~2분** — 이 디렉터리에서 실습용 MySQL을 시작합니다. 기다리는 동안 [시뮬레이션](./viz/index.html)을 브라우저로 열고 1번과 2번 탭을 재생합니다. 어느 날짜에서 파란색이 화면을 거의 채우는지 확인하세요.

```bash
docker compose up -d --wait
```

**2~5분** — 아래 블록을 한 번 실행합니다. 날짜마다 힌트가 없는 쿼리를 먼저 실행하고 같은 쿼리에 힌트를 붙입니다. `--cold`가 매번 실습용 MySQL을 재시작하므로 이 실습 환경에서만 실행하세요.

```bash
for day in 2026-12-13 2026-01-02; do
  for hint in '' 'USE INDEX (idx_created_at)'; do
    echo "$day ${hint:-힌트 없음}"
    sql="SELECT id, customer_id, amount, created_at
      FROM orders $hint WHERE created_at >= '$day'
      ORDER BY id LIMIT 10"
    ./measure.sh --cold "$sql"
    ./measure.sh "EXPLAIN ANALYZE $sql"
  done
done
```

**5~8분** — 각 조합에서 첫 번째 출력의 주문 번호와 `disk_reads`를 기록하세요. 두 번째 출력은 같은 쿼리를 다시 실행한 `EXPLAIN ANALYZE`입니다. 여기서는 맨 아래 스캔 줄의 `actual time` 뒤에 있는 `rows`와 위쪽의 `Sort` 유무를 봅니다. 두 번째 실행은 캐시 상태가 달라집니다.

| 시작일 | 힌트 | 스캔에서 읽은 행 | Sort | 읽어 온 페이지 예시 |
| --- | --- | ---: | --- | ---: |
| 12월 13일 | 없음 | 약 199만 | 없음 | 35,631 |
| 12월 13일 | 날짜 인덱스 | 7,041 | 있음 | 165 |
| 1월 2일 | 없음 | 5,769 | 없음 | 180 |
| 1월 2일 | 날짜 인덱스 | 200만 | 있음 | 35,763 |

**8~10분** — 같은 날짜에서 두 쿼리가 반환한 주문 번호가 같은지 비교합니다. 12월에는 첫 주문이 `1992960`이고 1월에는 `5760`입니다. 1월의 힌트 쿼리에서 `Table scan`이 보이면 날짜 인덱스를 후보로 지정해도 전체 스캔을 선택할 수 있다는 뜻입니다. [두 실행 경로의 차이](./docs/2-use-index-hint.md#실행-경로-비교)를 확인한 뒤 실습 서버를 멈춥니다.

```bash
docker compose stop mysql
```

## 문서

처음 읽는다면 `0 → 1 → 2 → 3 → 4` 순서로 진행하는 것을 권장합니다. 4번 시각화 자료는 컨테이너 없이 브라우저만으로 열 수 있으므로 먼저 훑어봐도 됩니다.

| 번호 | 문서 | 내용 |
| --- | --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) | Docker Compose로 MySQL 8.4와 200만 행 테이블 구성, 측정 도구 사용법 |
| 1 | [배경 지식: page, 인덱스 크기, optimizer](./docs/1-feature-map.md) | page와 buffer pool, PRIMARY와 Secondary Index의 크기 차이, `EXPLAIN` 읽는 법 |
| 2 | [USE INDEX 문법과 사용 전후 비교](./docs/2-use-index-hint.md) | 문법, 42배 개선, 조건이 넓어졌을 때 106배 손해, 인덱스 이름 변경 시 오류 |
| 3 | [COUNT(*)와 USE INDEX](./docs/3-count-use-index.md) | `COUNT(*)`에 hint를 붙여 얻는 것이 거의 없는 이유와 잘못 붙였을 때의 손해 |
| 4 | [시각화 자료로 읽은 page 비교하기](./docs/4-visualization.md) | 읽은 page를 1칸 1 page로 칠해 hint 유무를 나란히 재생 |
| - | [트러블슈팅](./docs/troubleshooting.md) | 이미지 pull 제한, 시드 오류, 측정값 차이 대응 |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `compose.yaml` | MySQL 8.4.7, buffer pool 256MB, CPU 2코어 제한 |
| `db/init.sql` | `orders` 200만 행 시드와 인덱스 4개 |
| `measure.sh` | 쿼리 하나의 실행 시간, 읽은 page 수, handler 호출 수를 함께 출력 |
| `viz/index.html` | 읽은 page를 비교하는 2D 시각화 자료. 외부 라이브러리 없이 파일 하나로 동작 |
| `results/measurements.txt` | 문서에 쓴 측정 원본 출력 |
