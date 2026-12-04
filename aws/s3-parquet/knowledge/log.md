# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-01

* **Creation**: [비교 기준은 시간보다 GET 수와 전송 바이트로 잡는다](decisions/2026-12-measure-requests-and-bytes.md) 결정 기록. emulator에 지연이 없어 시간만으로는 결론이 뒤집힌다.
* **Creation**: [emulator S3는 1GiB 근처에서 업로드를 거부한다](topics/emulator-s3-capacity.md) 실측 기록. 데이터 크기와 삭제 순서를 정한 제약이다.
