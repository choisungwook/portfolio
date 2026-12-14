# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-14

* **Creation**: [호출당 비용이 큰 쿼리는 처리 한계를 계산해 두고, 넘은 뒤에는 pool을 늘려도 풀리지 않는다](topics/expensive-query-capacity.md) topic 기록. 실측한 처리 한계와 pool 40 재측정 결과를 다른 DB 핸즈온에서도 쓰려고 남긴다.
* **Creation**: [측정 환경은 1코어 제한, parallel query 끔, open model 부하로 고정한다](decisions/2026-12-measurement-setup.md) 결정 기록. 포화 지점 계산과 측정 해석을 같은 조건에서 유지하려고 남긴다.
