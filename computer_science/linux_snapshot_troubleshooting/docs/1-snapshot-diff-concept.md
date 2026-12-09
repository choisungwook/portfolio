# 1. n초 스냅샷 비교 기법과 기능 지도

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 누적 카운터를 n초 간격으로 두 번 읽고 차이를 간격으로 나누어 "지금 무엇이 얼마나 일하는지"를 프로세스별로 계산 |
| 쓰는 도구 | `/proc`, 직접 만든 [snapdiff.py](../scripts/snapdiff.py) |
| 입력 | stress-ng 디스크·메모리 부하, 닫힌 포트로 반복 접속 |
| 작업 | 1. 부하 기동 → 2. 5초 간격 스냅샷 diff 실행 → 3. 결과 해석 |
| 달성할 것 | sysstat과 below가 내부에서 하는 계산을 손으로 재현해, 이후 도구 출력의 각 열이 무엇의 차이인지 설명할 수 있음 |

## 스냅샷 비교 기법

서버가 느리다는 신고를 받으면 `top`부터 띄우는 경우가 많지만, `top`은 CPU와 메모리 크기를 보여 줄 뿐 "어느 프로세스가 디스크를 초당 몇 MB 쓰는지", "TCP 재전송이 지금 늘고 있는지"는 바로 알려 주지 않는다. 이 값들은 커널이 부팅 이후 누적한 카운터로만 존재하기 때문이다. `/proc/<pid>/io`의 `write_bytes`는 그 프로세스가 지금까지 쓴 총 바이트이고, `/proc/net/snmp`의 `RetransSegs`는 부팅 후 재전송한 세그먼트 총수다. 누적값 하나만 보면 크다는 것만 알 뿐 지금 늘고 있는지는 알 수 없다.

그래서 같은 카운터를 n초 간격으로 두 번 읽고(스냅샷), 차이를 n으로 나누어 초당 변화율로 바꾼다. 자동차 주행거리계 숫자를 1분 간격으로 두 번 읽어 속도를 구하는 것과 같다. `sar`, `pidstat`, `iostat`, `vmstat`, `below`, `atop`이 보여 주는 `/s` 단위 값은 모두 이 계산의 결과다. 도구마다 다른 점은 어떤 카운터를 읽는지, 결과를 파일로 남겨 나중에 다시 볼 수 있는지, 프로세스 단위까지 내려가는지다.

이 기법이 다루지 않는 것도 분명히 해 둔다. 스냅샷 비교는 "간격 안의 평균"이라서 1초 안에 끝나는 짧은 스파이크는 5초 평균에 묻힌다. 또한 두 스냅샷 사이에 생겼다가 사라진 프로세스는 양쪽에 모두 없으므로 계산 대상에서 빠진다. 짧게 사는 프로세스나 마이크로초 단위 지연은 eBPF 기반 추적(`biosnoop`, `tcpretrans` 등)이 맡는 영역이다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 누적 카운터(counter) | 부팅 또는 프로세스 시작 이후 계속 증가만 하는 값 | `/proc/<pid>/io`의 `write_bytes`, `Tcp.OutRsts` |
| 게이지(gauge) | 현재 상태를 나타내며 오르내리는 값 | `VmSwap`, RSS |
| 스냅샷 | 특정 시각에 카운터와 게이지를 한 번에 읽어 둔 값 | `snapshot_procs()` 한 번의 결과 |
| interval | 두 스냅샷 사이 간격. 짧을수록 스파이크가 잘 보이고 수집 부하가 커짐 | `-i 5` |
| minor fault | 접근한 페이지가 메모리에 없어 새로 할당하거나 연결하는 page fault. 디스크 IO 없음 | stress-ng-vm `minflt/s` 158952 |
| major fault | 페이지를 디스크(파일 또는 swap)에서 읽어 와야 하는 page fault. 지연을 직접 만듦 | 이 실습에서는 0 |
| RST | TCP 연결을 즉시 끊는 세그먼트. 닫힌 포트 접속, 강제 종료, 방화벽 reject에서 발생 | `Tcp.OutRsts` +224 |
| 재전송(retransmit) | ACK를 받지 못해 같은 세그먼트를 다시 보냄. 패킷 손실·혼잡의 신호 | `Tcp.RetransSegs` (이 환경에서는 재현 불가) |

## 시스템이 이 기능을 제공해야 하는 이유

장애 대응에서 가장 비싼 질문은 "그때 무슨 일이 있었나"다. 디스크 지연이 30초 동안 튀고 사라졌다면, 사람이 터미널에 접속했을 때는 이미 정상이다. 누적 카운터는 그 30초의 흔적을 총합에 섞어 버리고, 순간 상태만 보여 주는 `top`은 과거를 기억하지 않는다. 일정 간격으로 스냅샷을 찍어 파일에 남겨 두면 장애가 끝난 뒤에도 그 구간의 변화율을 다시 계산할 수 있다. `sar`의 상시 수집과 `below record`가 그 역할을 한다.

프로세스 단위가 필요한 이유도 같다. `sar -d`가 디스크 `%util` 53%를 보여 줘도 그 IO를 누가 일으켰는지는 알 수 없다. 범인을 찾으려면 같은 구간의 프로세스별 `write_bytes` 차이가 필요하다.

## 대안 비교

| 방식 | 프로세스 단위 | 과거 재생 | 네트워크 RST·재전송 | 비고 |
|---|---|---|---|---|
| `/proc` 직접 diff([snapdiff.py](../scripts/snapdiff.py)) | O | X (출력 저장 시만) | 시스템 전체만 | 원리 이해용, 설치 불필요 |
| `pidstat` | O | X | X | sysstat 포함, 실시간 확인용 |
| `sar` | X (시스템 전체) | O (`/var/log/sysstat`) | O (`-n ETCP`) | 대부분 배포판 기본 패키지 |
| `nstat` | X | 이력 파일로 직전 대비 | O (모든 TCP 카운터) | 0인 값은 `-z` 없으면 숨김 |
| `below` | O (cgroup·프로세스) | O (`replay`, `dump`) | 시스템 전체 | cgroup v2 필수 |
| `atop` | O | O (`-w`/`-r` 원시 파일) | 일부 | below와 비슷한 위치 |
| Prometheus node_exporter | X (process-exporter 별도) | O | O | 상시 모니터링, 설치·저장소 필요 |

## 기능 지도

아래 그림은 자원별로 어떤 커널 카운터를 어떤 도구가 읽는지와 시나리오 번호를 나타낸다.

```mermaid
flowchart LR
  subgraph kernel["커널 누적 카운터"]
    pio["/proc/PID/io<br/>read_bytes, write_bytes"]
    pstat["/proc/PID/stat<br/>minflt, majflt"]
    pstatus["/proc/PID/status<br/>VmSwap"]
    disk["/proc/diskstats"]
    vmstat["/proc/vmstat<br/>pgfault, pswpin"]
    snmp["/proc/net/snmp, netstat<br/>RetransSegs, OutRsts"]
    dev["/proc/net/dev"]
  end
  pio --> pidstat
  pstat --> pidstat
  pio --> snapdiff
  pstat --> snapdiff
  pstatus --> snapdiff
  disk --> sar
  vmstat --> sar
  snmp --> sar
  dev --> sar
  snmp --> nstat
  snmp --> snapdiff
  pio --> below
  vmstat --> below
  snmp --> below
```

| 기능 | 도구 | 시나리오 |
|---|---|---|
| 스냅샷 diff 원리 | `/proc`, snapdiff.py | 1 |
| 프로세스·디바이스별 disk IO | `pidstat -d`, `sar -d` | [2](2-disk-io.md) |
| 대역폭, RST, 재전송 | `sar -n DEV,ETCP`, `nstat` | [3](3-network.md) |
| swap, page fault | `pidstat -r`, `sar -B -W`, `VmSwap` | [4](4-memory.md) |
| 기록·과거 재생 | `below record/replay/dump` (이론) | [5](5-below.md) |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `/proc/<pid>/io` | 프로세스가 블록 계층에 요청한 읽기·쓰기 바이트 누적 |
| `/proc/<pid>/stat` | 10번째·12번째 필드가 minor·major fault 누적 |
| `/proc/<pid>/status` | `VmSwap`: 지금 swap에 나가 있는 그 프로세스의 메모리(게이지) |
| `/proc/net/snmp`, `/proc/net/netstat` | 시스템 전체 TCP 카운터. 프로세스 단위 값은 커널이 제공하지 않음 |
| snapdiff.py | 위 파일을 n초 간격으로 읽어 차이를 출력 |

## 흐름

snapdiff.py가 스냅샷 두 개로 초당 값을 만드는 순서다.

```mermaid
sequenceDiagram
  participant S as snapdiff.py
  participant P as /proc
  S->>P: t0 스냅샷 (모든 PID 카운터 + TCP 카운터)
  Note over S: interval초 대기
  S->>P: t1 스냅샷
  S->>S: t0, t1 양쪽에 있는 PID만 차이 계산
  S->>S: 차이 / interval = 초당 값, 큰 순 정렬
  Note over S: t1을 다음 비교의 t0로 사용
```

## 실습

환경 준비는 [setup.md](setup.md)를 따른다. 명령은 저장소 루트에서 시작한다.

### 1. 디스크·메모리·RST 부하 기동

세 가지 자원을 동시에 움직여 diff 결과에서 각각 다른 프로세스와 카운터로 구분되는지 확인한다. `--hdd`는 파일 쓰기를, `--vm`은 메모리 할당·해제 반복으로 minor fault를, 닫힌 포트 9번 접속 반복은 커널이 보내는 RST를 만든다.

```bash
cd computer_science/linux_snapshot_troubleshooting
stress-ng --hdd 1 --hdd-bytes 512M -t 14s >/dev/null 2>&1 &
stress-ng --vm 1 --vm-bytes 256M -t 14s >/dev/null 2>&1 &
( end=$((SECONDS+14)); while [ $SECONDS -lt $end ]; do (exec 3<>/dev/tcp/127.0.0.1/9) 2>/dev/null; sleep 0.02; done ) &
sleep 3
```

부하를 먼저 띄우고 3초 기다리는 데에는 이유가 있다. 처음에 스냅샷을 찍은 뒤 부하를 띄웠더니 stress-ng 프로세스가 첫 스냅샷에 없어서 결과에서 빠졌다. 두 스냅샷에 모두 존재하는 PID만 비교할 수 있다는 이 기법의 한계를 그대로 보여 주는 현상이다.

### 2. 5초 간격 스냅샷 diff 2회 실행

[read_proc()](../scripts/snapdiff.py#L41)가 PID마다 카운터를 읽고, [diff_procs()](../scripts/snapdiff.py#L85)가 두 스냅샷의 차이를 계산한다. `-n 5`는 상위 5개 프로세스만 출력한다.

```bash
sudo python3 scripts/snapdiff.py -i 5 -c 2 -n 5
```

```text
--- 00:05:10 (interval 5s)
    PID COMM                rKB/s     wKB/s  minflt/s  majflt/s  dSwapKB   SwapKB
   2662 stress-ng-hdd        13.6  998441.6       0.0       0.0        0        0
     47 kworker/u16:2-e       0.0       2.4       0.0       0.0        0        0
   2657 stress-ng-vm          0.0       0.0  158952.0       0.0        0        0
   2639 bash                  0.0       0.0    2921.0       0.0        0        0
    131 claude                0.0       0.0      47.6       0.0        0        0
Tcp.AttemptFails=+224  Tcp.EstabResets=+0  Tcp.OutRsts=+224  Tcp.RetransSegs=+0  TcpExt.TCPAbortOnClose=+0  TcpExt.TCPAbortOnData=+0  TcpExt.TCPTimeouts=+0
--- 00:05:15 (interval 5s)
    PID COMM                rKB/s     wKB/s  minflt/s  majflt/s  dSwapKB   SwapKB
   2662 stress-ng-hdd        12.8  969609.6       0.0       0.0        0        0
   2916 python3               0.0       1.6       1.0       0.0        0        0
   2657 stress-ng-vm          0.0       0.0   26214.6       0.0        0        0
   2639 bash                  0.0       0.0    2908.6       0.0        0        0
    131 claude                0.0       0.0       6.4       0.0        0        0
Tcp.AttemptFails=+223  Tcp.EstabResets=+0  Tcp.OutRsts=+223  Tcp.RetransSegs=+0  TcpExt.TCPAbortOnClose=+0  TcpExt.TCPAbortOnData=+0  TcpExt.TCPTimeouts=+0
```

PID, 시각, 수치는 실행마다 달라진다.

### 3. 결과 해석

디스크 쓰기는 `stress-ng-hdd` 하나가 초당 약 970MB~1GB를 차지했고, 나머지 프로세스는 거의 0이다. 시스템 전체 IO 그래프만 봤다면 "디스크가 바쁘다"에서 멈췄겠지만, 프로세스 단위 diff는 원인 프로세스를 바로 지목한다.

`stress-ng-vm`의 minor fault는 첫 구간 158952/s에서 둘째 구간 26214/s로 줄었다. stress-ng가 256MB를 다시 매핑하는 시점이 첫 구간에 몰렸기 때문이다. 같은 프로세스라도 구간마다 값이 크게 달라지므로 한 번의 비교로 판단하지 말고 여러 구간을 이어 봐야 한다. major fault가 0인 것은 swap이 없고 파일 매핑을 읽는 부하가 아니었기 때문이다.

TCP 카운터는 5초마다 `OutRsts`와 `AttemptFails`가 같은 수(약 224)만큼 늘었다. 닫힌 포트로 SYN을 보내면 서버 쪽 커널이 RST를 보내고(`OutRsts`), 클라이언트 쪽은 연결 시도 실패(`AttemptFails`)로 센다. 루프백이라 한 호스트에서 양쪽이 함께 증가했다. 이 값들은 시스템 전체 카운터라서 어느 프로세스가 RST를 받았는지는 알려 주지 않는다. 프로세스 단위 연결 상태는 `ss -tinp`로 따로 확인해야 하며, 이 내용은 [3. 네트워크](3-network.md)에서 다룬다.

## 부록. 실무에서 얻는 것

- interval은 문제의 지속 시간보다 짧아야 한다. 10초짜리 IO 스파이크를 60초 간격으로 보면 평균이 1/6로 희석되어 정상처럼 보인다. 반대로 1초 간격으로 모든 PID를 읽으면 프로세스가 수천 개인 서버에서는 수집기 자체가 CPU를 쓴다.
- `/proc/<pid>/io`의 `write_bytes`는 page cache에 더러운 페이지를 만든 시점에 그 프로세스로 집계되고, 실제 디스크 기록은 나중에 커널 스레드(`kworker`, `jbd2`)가 한다. 그래서 디바이스 지표와 프로세스 지표의 시각이 어긋날 수 있다.
- 네트워크는 커널이 프로세스 단위 바이트 카운터를 제공하지 않는다. 프로세스별 대역폭이 필요하면 `nethogs`, `ss -tinp`의 `bytes_sent`, cgroup 단위 eBPF 계측 중 하나를 골라야 한다.

## 참고 문서

1. [Linux kernel: The /proc Filesystem](https://docs.kernel.org/filesystems/proc.html)
2. [sysstat 공식 사이트](https://sysstat.github.io/)
3. [below README](https://github.com/facebookincubator/below)
