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
