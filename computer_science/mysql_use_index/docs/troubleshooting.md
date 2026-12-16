# 트러블슈팅

## `docker compose up`에서 이미지 pull이 429 Too Many Requests로 실패

Docker Hub의 익명 pull 한도에 걸린 경우입니다. 같은 이미지를 Google의 Docker Hub mirror에서 받아 `compose.yaml`이 쓰는 이름으로 tag를 붙입니다.

```bash
docker pull mirror.gcr.io/library/mysql:8.4.7
docker tag mirror.gcr.io/library/mysql:8.4.7 mysql:8.4.7
```

## `--wait`가 끝나지 않고 컨테이너가 unhealthy

healthcheck는 시드 마지막에 만드는 `shop.seed_done` 테이블을 확인합니다. 시드가 오류로 멈추면 이 테이블이 생기지 않습니다. 로그에서 `ERROR`를 찾습니다.

```bash
docker compose logs mysql | grep -i error
```

`db/init.sql`은 데이터 볼륨이 비어 있을 때만 실행됩니다. 스크립트를 고친 뒤에는 `docker compose down -v`로 볼륨을 지우고 다시 띄웁니다.

## hint 없는 쿼리의 `EXPLAIN`이 문서와 다른 `key`를 보여 줌

시나리오 2의 쿼리는 날짜 조건에 따라 계획이 달라집니다. 조건이 `'2026-12-14 00:00:00'`이면 optimizer가 hint 없이도 `idx_created_at`을 고릅니다. 문서의 날짜 `'2026-12-13 00:00:00'`을 그대로 썼는지 확인합니다.

시나리오 3의 4단계는 buffer pool 상태에 따라 계획이 달라지는 것 자체가 관측 대상입니다. 재시작 직후에 `idx_status`가 나오거나 풀 스캔 뒤에도 `idx_status_created`가 나오면, 단계 사이에 다른 쿼리를 실행해 buffer pool 내용이 달라졌을 수 있습니다. `docker compose restart mysql`부터 순서대로 다시 실행합니다.

## `measure.sh`의 `disk_reads`가 문서보다 훨씬 작음

`--cold` 없이 실행하면 직전 쿼리가 올려 둔 page를 buffer pool에서 읽습니다. 문서의 cold 수치와 비교하려면 `--cold`를 붙입니다.

## 3D 자료가 빈 화면이거나 "three.js를 불러오지 못했습니다"가 표시됨

`viz/index.html`은 three.js를 `cdn.jsdelivr.net`에서 불러옵니다. 인터넷 연결과 CDN 차단 여부를 확인합니다. 사내망처럼 CDN이 막힌 환경이면 `three@0.170.0`의 `build/three.module.js`와 `examples/jsm/controls/OrbitControls.js`를 내려받아 `viz/` 아래에 두고, `index.html`의 `importmap` 경로를 그 파일로 바꿉니다. 이때는 파일을 직접 열지 말고 `python3 -m http.server 18080 -d viz`로 띄워 `http://localhost:18080`에서 엽니다. 브라우저가 `file://`의 로컬 module import를 막기 때문입니다.
