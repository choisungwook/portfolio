# 트러블슈팅

## `docker compose up`에서 이미지 pull이 429 Too Many Requests로 실패하는 경우

Docker Hub의 익명 pull 횟수 제한에 걸린 경우입니다. 같은 이미지를 Google의 Docker Hub mirror에서 받은 뒤 `compose.yaml`이 참조하는 이름으로 tag를 붙입니다.

```bash
docker pull mirror.gcr.io/library/mysql:8.4.7
docker tag mirror.gcr.io/library/mysql:8.4.7 mysql:8.4.7
```

## `--wait`가 끝나지 않고 컨테이너가 unhealthy 상태인 경우

컨테이너의 healthcheck는 시드 스크립트 마지막에 생성하는 `shop.seed_done` 테이블의 존재를 확인합니다. 초기 데이터 적재 중 오류가 발생하면 이 테이블이 생성되지 않습니다. 컨테이너 로그에서 `ERROR` 항목을 확인합니다.

```bash
docker compose logs mysql | grep -i error
```

`db/init.sql`은 데이터 볼륨이 비어 있는 최초 기동 시에만 실행됩니다. 스크립트를 수정한 뒤에는 `docker compose down -v`로 볼륨을 완전히 삭제하고 다시 기동합니다.

## hint 없는 쿼리의 `EXPLAIN`이 문서와 다른 `key`를 출력하는 경우

시나리오 2의 쿼리는 `WHERE` 절의 날짜 조건 범위에 따라 실행 계획이 달라집니다. 예를 들어 조건을 `'2026-12-14 00:00:00'`으로 좁히면 optimizer가 hint 없이도 `idx_created_at`을 선택합니다. 문서와 동일한 날짜 조건(`'2026-12-13 00:00:00'`)을 사용했는지 확인합니다.

시나리오 3의 4단계는 buffer pool 적재 상태에 따라 실행 계획이 바뀌는 현상 자체를 관측하는 실습입니다. 재시작 직후에 `idx_status`가 나오거나 풀 스캔 뒤에도 `idx_status_created`가 유지된다면, 단계 사이에 다른 쿼리가 실행되어 buffer pool 구성이 달라졌을 가능성이 높습니다. `docker compose restart mysql`부터 순서대로 다시 실행합니다.

## `measure.sh`의 `disk_reads`가 문서보다 훨씬 작게 나오는 경우

`--cold` 옵션 없이 실행하면 직전 쿼리가 buffer pool에 올려 둔 page를 메모리 캐시에서 그대로 읽습니다. 문서의 cold 측정치와 비교하려면 반드시 `--cold` 옵션을 붙여 실행합니다.

## 3D 자료가 빈 화면이거나 "three.js를 불러오지 못했습니다"가 표시되는 경우

`viz/index.html`은 three.js를 `cdn.jsdelivr.net`에서 불러옵니다. 인터넷 연결 상태와 CDN 차단 여부를 확인합니다. 사내망처럼 외부 CDN 접근이 막힌 환경이라면 `three@0.170.0`의 `build/three.module.js`와 `examples/jsm/controls/OrbitControls.js` 파일을 내려받아 `viz/` 디렉터리에 두고, `viz/index.html`의 `importmap` 경로를 로컬 파일로 수정합니다. 이때는 브라우저가 `file://` 프로토콜에서의 로컬 ES module import를 차단하므로, 파일을 직접 열지 말고 `python3 -m http.server 18080 -d viz`로 정적 서버를 띄워 `http://localhost:18080`에서 엽니다.
