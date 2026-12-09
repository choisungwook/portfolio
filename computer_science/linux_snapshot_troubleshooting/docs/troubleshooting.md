# Troubleshooting

## 스냅샷 diff 결과에 부하 프로세스가 나오지 않음

- 증상: snapdiff.py를 먼저 실행하고 1초 뒤 stress-ng를 띄웠더니 결과에 stress-ng가 없고, 부하를 띄운 셸(`bash`)만 큰 쓰기 값으로 나왔다.
- 원인: 두 스냅샷에 모두 있는 PID만 비교한다. 첫 스냅샷 이후 생긴 프로세스는 비교 대상이 아니다. `bash`가 나온 것은 서브셸이 `exec`으로 `dd`가 되어 PID는 그대로이고 첫 스냅샷의 이름(`bash`)이 남았기 때문이다.
- 해결: 부하를 먼저 띄우고 몇 초 기다린 뒤 스냅샷을 시작한다. 짧게 사는 프로세스를 잡아야 하면 eBPF 추적 도구를 쓴다.

## tc netem으로 패킷 손실을 넣을 수 없음

- 증상: `tc qdisc add dev lo root netem loss 5%`가 `Error: Specified qdisc kind is unknown.`으로 실패했다.
- 원인: 실행 환경 커널에 `sch_netem` 모듈이 없다.
- 해결: 재전송 재현은 이론으로 남겼다. netem이 있는 서버에서는 `sudo modprobe sch_netem` 뒤 다시 시도한다.

## nstat 출력에 지정한 카운터 일부가 없음

- 증상: `nstat TcpRetransSegs TcpOutRsts`에서 `TcpOutRsts`만 출력되었다.
- 원인: nstat는 증가량이 0인 카운터를 숨긴다.
- 해결: `-z`를 붙인다.
