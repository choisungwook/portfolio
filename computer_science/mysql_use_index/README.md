# MySQL USE INDEX 핸즈온

MySQL 8.4에서 `USE INDEX`가 무엇을 바꾸는지 200만 행 테이블로 실측합니다. optimizer가 정렬을 피하려고 PRIMARY를 골라 1.15초가 걸리는 쿼리를 `USE INDEX`로 27ms까지 줄이고, `COUNT(*)`에 붙인 `USE INDEX`가 아무 효과가 없는 경우, 430배 느려지는 경우, 11배 빨라지는 경우를 각각 재현합니다. 같은 쿼리들이 MySQL 내부에서 어떻게 실행되는지는 three.js 3D 자료로 단계별로 볼 수 있습니다.

## 문서

| 번호 | 문서 |
| --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) |
| 1 | [기능 지도: 쿼리 한 줄이 인덱스를 고르고 page를 읽기까지](./docs/1-feature-map.md) |
| 2 | [USE INDEX는 optimizer의 후보를 좁히고, 통계가 모르는 데이터 위치를 사람이 알려 준다](./docs/2-use-index-hint.md) |
| 3 | [COUNT(*)의 USE INDEX는 어느 B+Tree를 셀지 정한다](./docs/3-count-use-index.md) |
| 4 | [3D 자료로 실행 과정 따라가기](./docs/4-3d-visualization.md) |
| - | [트러블슈팅](./docs/troubleshooting.md) |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `compose.yaml` | MySQL 8.4.7, buffer pool 256MB, CPU 2코어 제한 |
| `db/init.sql` | `orders` 200만 행 시드와 인덱스 4개 |
| `measure.sh` | 쿼리 하나의 실행 시간, 읽은 page 수, handler 호출 수를 함께 출력 |
| `viz/index.html` | three.js 3D interactive 학습 자료. 파일 하나로 동작 |
| `results/measurements.txt` | 문서에 쓴 측정 원본 출력 |
