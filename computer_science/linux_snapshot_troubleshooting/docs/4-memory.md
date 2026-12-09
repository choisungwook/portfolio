# 4. swap과 page fault 비교

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | n초 구간의 page fault와 swap in/out 증가량을 시스템과 프로세스 단위로 보고, 메모리 부족이 지연을 만들고 있는지 판단 |
| 쓰는 도구 | `pidstat -r`, `sar -B -W`, `/proc/<pid>/status`의 `VmSwap` |
| 입력 | `stress-ng --vm 1 --vm-bytes 256M` 할당·해제 반복 |
| 작업 | 1. pidstat 프로세스 fault → 2. sar 시스템 fault·swap → 3. 프로세스별 swap 사용량(이론) |
| 달성할 것 | minor fault와 major fault, swap 사용량(게이지)과 swap 활동(카운터)을 구분해 "swap이 있다"와 "swap 때문에 느리다"를 가려냄 |

## 메모리 지표에서 가장 흔한 오해

`free`에서 swap 사용량이 2GB로 보이면 메모리 부족으로 판단하기 쉽지만, 사용량은 게이지라서 과거 어느 시점에 내보낸 페이지가 아직 swap에 남아 있다는 뜻일 뿐이다. 그 페이지를 다시 쓰지 않으면 성능에 영향이 없다. 지연을 만드는 것은 지금 이 순간 swap에서 페이지를 읽어 오는 활동, 즉 `pswpin/s`와 major fault다. 그래서 메모리도 디스크·네트워크와 마찬가지로 누적 카운터의 n초 차이를 봐야 한다.

page fault도 둘로 나뉜다. minor fault는 처음 접근한 익명 메모리에 물리 페이지를 붙이거나 이미 page cache에 있는 파일 페이지를 연결하는 일로, 디스크 IO 없이 마이크로초 단위로 끝난다. major fault는 페이지를 디스크(실행 파일, mmap한 파일, swap)에서 읽어야 하므로 밀리초 단위로 스레드를 멈춘다. minor fault가 초당 수십만이어도 정상일 수 있지만, major fault가 꾸준히 늘면 메모리가 작업 집합(working set)을 담지 못한다는 신호다.

### 용어

| 용어 | 뜻 | pidstat·sar 열 | 이 실습의 예 |
|---|---|---|---|
| minor fault | 디스크 IO 없는 page fault | `minflt/s` / `fault/s`(minor+major 합) | 198248.40 |
| major fault | 디스크에서 페이지를 읽는 page fault | `majflt/s` | 0.00 |
| swap in/out | swap 장치에서 읽고 쓴 페이지 수 | `pswpin/s`, `pswpout/s` | 0 (swap 없음) |
| `pgscank/s`, `pgscand/s` | kswapd·직접 회수(direct reclaim)가 스캔한 페이지 | sar `-B` | 0 |
| `%vmeff` | 스캔 대비 회수 성공 비율. 회수가 없으면 0 | sar `-B` | 0.00 |
| `VmSwap` | 지금 swap에 나가 있는 그 프로세스의 메모리(게이지) | `/proc/<pid>/status` | 0 kB |

## pidstat 예제

pidstat는 어느 프로세스가 page fault를 일으키는지 실시간으로 보여 준다. 환경 준비는 [setup.md](setup.md)를 따른다.

### 1. 메모리 부하 중 프로세스별 page fault 확인

`--vm`은 256MB를 mmap하고 쓰고 해제하기를 반복하므로 매번 새 페이지에서 minor fault가 발생한다.

```bash
stress-ng --vm 1 --vm-bytes 256M -t 14s >/dev/null 2>&1 &
sleep 2
pidstat -r -l 5 1
```

아래 출력은 [2. disk IO 2단계](2-disk-io.md#2-pidstat으로-같은-구간의-프로세스-io-확인)에서 세 부하를 동시에 띄우고 실행한 `pidstat`의 `-r` 부분이다.

```text
00:05:25      UID       PID  minflt/s  majflt/s     VSZ     RSS   %MEM  Command
00:05:30        0      3943 198248.40      0.00  605700  297820   1.81  stress-ng-vm [run]
```

초당 약 20만 번의 minor fault가 발생했지만 major fault는 0이다. 새 익명 메모리를 계속 할당하는 동작이라 디스크에서 읽을 페이지가 없기 때문이다. RSS 약 290MB는 `--vm-bytes 256M`에 stress-ng 자체 메모리가 더해진 값이다. 이 정도 minor fault는 CPU(`%system`)를 쓰긴 하지만 IO 지연을 만들지는 않는다.

## sar 예제

sar는 시스템 전체의 fault, 페이지 회수, swap 활동을 기록한다. "그 시각에 커널이 메모리를 회수하느라 바빴나"를 장애 뒤에 확인할 때 쓴다.

### 2. 같은 구간의 시스템 fault와 swap 활동 확인

[2. disk IO 1단계](2-disk-io.md#1-디스크메모리rst-부하-기동과-sar-이진-기록)에서 디스크·메모리·RST 부하를 동시에 띄우고 기록한 이진 파일을 재생한다.

```bash
LC_ALL=C sar -f /tmp/sa.bin -B -W
```

```text
00:05:25     pswpin/s pswpout/s
00:05:30         0.00      0.00
00:05:35         0.00      0.00

00:05:25     pgpgin/s pgpgout/s   fault/s  majflt/s  pgfree/s pgscank/s pgscand/s pgsteal/s    %vmeff
00:05:30         0.00 968345.60 208551.80      0.00 434484.80      0.00      0.00      0.00      0.00
00:05:35         7.20 1048618.40  36548.60      0.00 304648.80      0.00      0.00      0.00      0.00
```

`fault/s`가 첫 구간 20만에서 둘째 구간 3.6만으로 떨어진 흐름은 [1번 시나리오](1-snapshot-diff-concept.md#3-결과-해석)의 snapdiff 결과와 같다. `pgpgout/s`가 초당 약 1GB인 것은 swap이 아니라 같은 구간에 돌던 `stress-ng --hdd`의 파일 쓰기다. 이름이 비슷해 혼동하기 쉬운데, `pgpgin/pgpgout`은 모든 블록 IO를 KB로 센 값이고 swap 활동은 `-W`의 `pswpin/pswpout`에만 나온다. `pgscank/s`, `pgscand/s`가 0이므로 메모리 16GB 중 여유가 많아 커널이 페이지 회수를 시작하지 않았다.

메모리가 실제로 부족한 서버라면 이 표에서 `pgscand/s`(direct reclaim, 할당하려던 프로세스가 직접 회수하느라 멈춤)가 늘고, 이어서 `pswpin/s`와 `majflt/s`가 함께 늘어난다. 이 순서를 보면 메모리 부족이 지연으로 번지는 시점을 짚을 수 있다.

## 프로세스별 swap 사용량 확인 (이론)

이 컨테이너는 swap이 없어 아래 단계는 실행하지 않았다. 커널은 프로세스별 swap in/out 카운터를 제공하지 않고, `VmSwap`(지금 swap에 나가 있는 양) 게이지만 제공한다. 그래서 "누가 swap을 쓰고 있나"는 `VmSwap`의 n초 차이로, "누가 swap 때문에 느린가"는 같은 프로세스의 `majflt/s`로 판단한다. snapdiff.py의 `dSwapKB` 열이 [VmSwap 차이](../scripts/snapdiff.py#L100)를 출력하는 이유다.

현재 swap 사용량 상위 프로세스는 아래 명령으로 본다.

```bash
grep VmSwap /proc/[0-9]*/status 2>/dev/null | sort -k2 -n -r | head
```

swap이 있는 서버에서 메모리 압박을 만들어 보려면 swap을 켠 뒤 물리 메모리보다 큰 할당을 유지한다. 이때 `stress-ng --vm-keep`은 한 번 할당한 메모리를 계속 붙잡는다.

```bash
stress-ng --vm 1 --vm-bytes 110% --vm-keep -t 60s &
pidstat -r 5
sar -B -W 5
```

## 부록. 실무에서 얻는 것

- swap 사용량이 크고 `pswpin/s`가 0이면 급히 손댈 필요가 없다. 반대로 사용량이 작아도 `pswpin/s`와 `majflt/s`가 함께 늘면 지금 지연을 만들고 있다.
- `/proc/pressure/memory`(PSI)의 `some`, `full` 값은 메모리 대기로 멈춘 시간 비율이다. major fault 수보다 "실제로 얼마나 멈췄나"를 직접 보여 주며, cgroup v2에서는 cgroup 단위로도 제공된다. below가 cgroup 단위 PSI를 기록하는 것도 이 때문이다.
- `fault/s`는 minor와 major의 합이다. sar `-B`만 보고 fault가 많다고 판단하지 말고 `majflt/s`를 따로 확인한다.
