# (실습안함) 리눅스 서버 n초 스냅샷 비교 트러블슈팅

서버가 느려졌을 때 프로세스별 disk IO, 네트워크(대역폭, RST, 재전송), 메모리(swap, page fault)를 n초 간격으로 스냅샷 찍고 차이를 비교해 원인 프로세스를 좁히는 기법을 정리한 핸즈온이다.

`/proc` 직접 diff 스크립트, `pidstat`, `sar`, `nstat`은 Ubuntu 24.04 컨테이너에서 실행한 출력을 실었다. 실행 환경이 cgroup v1이고 swap과 `tc netem`이 없어 below, TCP 재전송 재현, 프로세스별 swap은 이론으로만 남겼다.

## 문서

| 문서 | 내용 |
|---|---|
| [setup](docs/setup.md) | sysstat·stress-ng 설치, sar 상시 수집, below 설치 |
| [1. 스냅샷 비교 기법과 기능 지도](docs/1-snapshot-diff-concept.md) | 누적 카운터와 n초 diff 원리, 도구 비교, `/proc` 직접 diff 실습 |
| [2. disk IO](docs/2-disk-io.md) | `sar -d`로 디바이스 포화, `pidstat -d`로 원인 프로세스 |
| [3. 네트워크](docs/3-network.md) | `sar -n DEV,TCP,ETCP`, `nstat`로 대역폭·RST·재전송, `ss -tinp`로 연결 단위 |
| [4. 메모리](docs/4-memory.md) | minor/major fault, swap 사용량과 swap 활동 구분 |
| [5. below (이론)](docs/5-below.md) | 상시 기록과 과거 시점 replay, dump |
| [troubleshooting](docs/troubleshooting.md) | 실습 중 겪은 문제 |

## 코드

| 파일 | 내용 |
|---|---|
| [scripts/snapdiff.py](scripts/snapdiff.py) | `/proc`을 n초 간격으로 읽어 프로세스별 IO·page fault·swap과 TCP 카운터 증가량 출력 |
