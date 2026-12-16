# MySQL USE INDEX 핸즈온

MySQL 8.4에서 `USE INDEX`가 쿼리 실행 계획과 디스크 I/O를 어떻게 바꾸는지 200만 행 테이블로 실측하는 학습 가이드입니다. 데이터베이스 내부 동작을 깊이 다루어 보지 않은 소프트웨어 엔지니어도 따라갈 수 있도록, InnoDB의 B+Tree 저장 구조와 optimizer의 비용 계산 원리부터 차근차근 정리했습니다.

실습에서는 optimizer가 정렬 비용을 피하려고 기본 키 인덱스(PRIMARY)를 선택해 1.15초가 걸리는 쿼리를 `USE INDEX`로 27ms까지 단축하는 과정을 확인합니다. 이어서 `COUNT(*)`에 붙인 `USE INDEX`가 아무 효과가 없는 경우, 430배 느려지는 경우, 11배 빨라지는 경우를 각각 재현하고, 같은 쿼리들이 MySQL 내부에서 어떻게 실행되는지 three.js 3D 자료로 단계별로 살펴봅니다.

## 문서

처음 읽는다면 `0 → 1 → 2 → 3 → 4` 순서로 진행하는 것을 권장합니다.

| 번호 | 문서 | 내용 |
| --- | --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) | Docker Compose로 MySQL 8.4와 200만 행 테이블 구성, 측정 도구 사용법 |
| 1 | [기능 지도: 쿼리 실행 흐름과 InnoDB 인덱스 구조](./docs/1-feature-map.md) | SQL 실행 단계, B+Tree와 page/buffer pool 구조, `EXPLAIN` 읽는 법 |
| 2 | [USE INDEX의 동작 원리와 실행 계획 개선](./docs/2-use-index-hint.md) | optimizer의 통계 한계, `USE INDEX`와 `FORCE INDEX` 비교, 대안과 `optimizer_trace` |
| 3 | [COUNT(*)와 USE INDEX의 관계](./docs/3-count-use-index.md) | `COUNT(*)`의 인덱스 선택 규칙, 잘못된 hint의 영향, buffer pool에 따른 계획 변화 |
| 4 | [3D 자료로 실행 과정 따라가기](./docs/4-3d-visualization.md) | 시나리오 2·3의 B+Tree 탐색 범위를 3D 장면으로 단계별 확인 |
| - | [트러블슈팅](./docs/troubleshooting.md) | 이미지 pull 제한, 시드 오류, 측정값 차이 대응 |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `compose.yaml` | MySQL 8.4.7, buffer pool 256MB, CPU 2코어 제한 |
| `db/init.sql` | `orders` 200만 행 시드와 인덱스 4개 |
| `measure.sh` | 쿼리 하나의 실행 시간, 읽은 page 수, handler 호출 수를 함께 출력 |
| `viz/index.html` | three.js 3D interactive 학습 자료. 파일 하나로 동작 |
| `results/measurements.txt` | 문서에 쓴 측정 원본 출력 |
