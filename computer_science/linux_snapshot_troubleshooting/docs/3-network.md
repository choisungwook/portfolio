# 3. 네트워크 대역폭, RST, 재전송 비교

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | n초 구간의 인터페이스 대역폭과 TCP 오류 카운터(RST, 재전송, 연결 실패) 증가량을 보고, 문제 연결을 프로세스까지 좁힘 |
| 쓰는 도구 | `sar -n DEV,TCP,ETCP`, `nstat`, `ss -tinp` |
| 입력 | 닫힌 포트(127.0.0.1:9)로 반복 접속 |
| 작업 | 1. sar 재생 → 2. nstat 직전 대비 증가량 → 3. ss로 연결별 재전송 확인(이론) |
| 달성할 것 | RST와 재전송이 각각 어떤 상황의 신호인지 구분하고, 시스템 카운터에서 프로세스로 내려가는 순서를 익힘 |

## RST와 재전송이 알려 주는 것

두 카운터는 모두 "네트워크 오류"로 묶이지만 뜻이 다르다. RST는 상대가 연결을 명시적으로 거절했거나 끊었다는 뜻이다. 서비스가 내려가 포트가 닫혀 있거나, 애플리케이션이 데이터를 다 읽지 않고 소켓을 닫았거나(`TCPAbortOnClose`), 방화벽이 reject로 응답한 경우다. 응답이 즉시 오므로 클라이언트는 빠르게 실패한다.

재전송은 반대로 응답이 오지 않았다는 뜻이다. 패킷 손실, 링크 혼잡, 방화벽의 silent drop, 상대 서버의 과부하가 원인이다. 커널은 RTO(재전송 타임아웃)를 지수적으로 늘리며 다시 보내므로 클라이언트는 느려지다가 수십 초 뒤에야 실패한다. 그래서 "에러가 즉시 난다"면 RST 쪽을, "느리다가 타임아웃 난다"면 재전송 쪽을 먼저 본다. 보안장비 drop으로 생기는 이 차이는 [firewall_silent_drop_db](../../firewall_silent_drop_db/)에서 더 자세히 다룬다.

### 용어

| 용어 | 뜻 | sar 열 | nstat 이름 |
|---|---|---|---|
| 능동 연결 | 이 호스트가 연 연결(connect) | `active/s` | `TcpActiveOpens` |
| 수동 연결 | 이 호스트가 받은 연결(accept) | `passive/s` | `TcpPassiveOpens` |
| 연결 시도 실패 | SYN_SENT·SYN_RECV에서 CLOSED로 간 연결 | `atmptf/s` | `TcpAttemptFails` |
| established reset | ESTABLISHED·CLOSE_WAIT에서 RST로 끊긴 연결 | `estres/s` | `TcpEstabResets` |
| 재전송 세그먼트 | 다시 보낸 TCP 세그먼트 | `retrans/s` | `TcpRetransSegs` |
| 보낸 RST | 이 호스트가 보낸 RST 세그먼트 | `orsts/s` | `TcpOutRsts` |
| RTO 만료 | 재전송 타이머가 만료된 횟수 | - | `TcpExtTCPTimeouts` |

같은 카운터를 sar는 초당 값으로, nstat는 직전 실행 대비 증가량으로 보여 준다. 이름도 다르므로 위 표로 짝을 맞춰 둔다.

## sar 예제

sar는 인터페이스와 TCP 카운터를 시스템 전체 단위로 기록하고 재생한다. 장애가 지나간 뒤 그 구간에 RST나 재전송이 늘었는지 확인할 때 쓴다. 환경 준비는 [setup.md](setup.md)를 따른다.

### 1. RST 부하 중 sar 기록과 재생

닫힌 포트로 0.02초마다 접속을 시도하는 동안 sar로 기록한 뒤 `-n DEV,TCP,ETCP`로 재생한다. 인터페이스 출력에서 쓰지 않는 `ifb0`, `ifb1` 행은 생략했다.

```bash
( end=$((SECONDS+14)); while [ $SECONDS -lt $end ]; do (exec 3<>/dev/tcp/127.0.0.1/9) 2>/dev/null; sleep 0.02; done ) &
sleep 2
sar -o /tmp/sa.bin 5 2 >/dev/null
LC_ALL=C sar -f /tmp/sa.bin -n DEV,TCP,ETCP
```

```text
00:05:25        IFACE   rxpck/s   txpck/s    rxkB/s    txkB/s   rxcmp/s   txcmp/s  rxmcst/s   %ifutil
00:05:30           lo     89.20     89.20      4.36      4.36      0.00      0.00      0.00      0.00
00:05:30         eth0      0.60      0.60      0.50      0.73      0.00      0.00      0.00      0.00

00:05:25     active/s passive/s    iseg/s    oseg/s
00:05:30        44.60      0.00     89.80     90.20
00:05:35        44.80      0.00     90.40     91.00

00:05:25     atmptf/s  estres/s retrans/s isegerr/s   orsts/s
00:05:30        44.60      0.00      0.00      0.00     44.60
00:05:35        44.80      0.00      0.00      0.00     44.80
```

초당 약 44.7회 연결을 시도(`active/s`)했고 같은 수만큼 실패(`atmptf/s`)했으며, 커널이 같은 수의 RST를 보냈다(`orsts/s`). `passive/s`가 0인 것은 포트 9를 listen하는 프로세스가 없어 accept가 한 번도 일어나지 않았기 때문이다. `lo`의 `rxpck/s`가 89.2로 시도 횟수의 2배인 것은 SYN 하나와 RST 하나가 각각 패킷으로 세어졌기 때문이다. `%ifutil`은 인터페이스 속도를 알 수 없는 `lo`에서는 항상 0이므로, 실서버에서는 `eth0`의 `rxkB/s`, `txkB/s`를 링크 속도와 비교해 대역폭 포화를 판단한다.

## nstat 예제

nstat는 sar보다 훨씬 많은 TCP 카운터(TcpExt 100여 개)를 보여 주고, 실행할 때마다 이력 파일에 값을 저장해 다음 실행에서 증가량만 출력한다. 지금 이 순간 특정 카운터가 늘고 있는지 빠르게 확인할 때 쓴다.

### 2. 이력 초기화 후 5초 동안의 증가량 확인

`nstat -n`은 출력 없이 현재 값을 이력 파일에 저장만 한다. 그 뒤에 이름을 지정해 실행하면 저장 시점 이후 증가량이 나온다.

```bash
nstat -n
( end=$((SECONDS+5)); while [ $SECONDS -lt $end ]; do (exec 3<>/dev/tcp/127.0.0.1/9) 2>/dev/null; sleep 0.02; done )
nstat TcpOutRsts TcpAttemptFails TcpRetransSegs TcpExtTCPAbortOnData TcpExtTCPTimeouts
```

```text
#kernel
TcpAttemptFails                 186                0.0
TcpOutRsts                      186                0.0
```

5초 동안 RST 186개가 나갔다. 지정한 5개 중 2개만 출력되었는데, nstat는 증가량이 0인 카운터를 기본으로 숨기기 때문이다. 재전송이 0이라는 사실을 명시적으로 확인하려면 `-z`를 붙여야 하며, 붙이지 않으면 "출력에 없음"을 "값이 0"과 구분할 수 없다. 오른쪽 열(0.0)은 nstat 데몬 모드(`-d`)에서만 채워지는 평균 변화율이다.

### 3. 누적값 확인

`-a`는 이력 파일을 무시하고 부팅 후 누적값을 출력한다.

```bash
nstat -az | grep -E "TcpRetransSegs|TcpOutRsts"
```

```text
TcpRetransSegs                  0                  0.0
TcpOutRsts                      2156               0.0
```

## 재전송 재현이 불가능했던 이유와 ss로 프로세스까지 좁히는 방법 (이론)

이 핸즈온 컨테이너 커널에는 `tc netem` 모듈이 없어(`Specified qdisc kind is unknown`) 인위적인 패킷 손실을 만들 수 없었고, `TcpRetransSegs`는 끝까지 0이었다. netem을 쓸 수 있는 서버라면 아래처럼 루프백에 5% 손실을 넣고 iperf3로 트래픽을 흘려 재전송을 만든다.

```bash
sudo tc qdisc add dev lo root netem loss 5%
iperf3 -s -D && iperf3 -c 127.0.0.1 -t 10
sudo tc qdisc del dev lo root
```

`nstat`과 `sar`는 시스템 전체 값이라 어느 프로세스의 연결이 재전송하는지 알려 주지 않는다. 연결 단위로 내려가려면 `ss -tinp`를 쓴다. `-i`는 소켓마다 커널 TCP 상태(`retrans:현재/누적`, `rto`, `rtt`, `bytes_sent`)를 보여 주고 `-p`는 소켓을 가진 프로세스를 보여 준다.

```bash
ss -tinp state established '( dport = :5432 )'
```

`ss`도 순간값이므로 n초 간격으로 두 번 찍어 연결별 `bytes_sent`와 `retrans` 누적값의 차이를 보는 방식은 같다. 다만 연결이 짧게 열리고 닫히면 두 스냅샷에 모두 남지 않으므로, 그런 경우에는 eBPF 기반 `tcpretrans`(bcc)로 재전송 이벤트를 하나씩 받는 편이 낫다.

## 부록. 실무에서 얻는 것

- RST가 늘 때 `orsts/s`(내가 보냄)와 `estres/s`(established 연결이 RST로 끊김)를 구분한다. 내가 보내는 RST가 많으면 우리 쪽 포트가 닫혀 있거나 애플리케이션이 소켓을 일찍 닫는 것이고, established reset이 많으면 상대나 중간 장비가 끊는 쪽을 의심한다.
- 재전송률은 절대값보다 `retrans/s ÷ oseg/s` 비율로 본다. 트래픽이 많은 서버에서 초당 재전송 수십 개는 정상 범위일 수 있다.
- nstat는 실행한 사용자의 이력 파일(`/tmp/.nstat.u<UID>` 등)을 공유하므로, 다른 사람이 같은 계정으로 nstat를 실행하면 증가량 기준점이 바뀐다. 기준점을 확실히 하려면 `nstat -n`을 직접 실행한 뒤 측정한다.
