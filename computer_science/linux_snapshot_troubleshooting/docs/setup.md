# 실습 환경 준비

이 핸즈온의 실측은 Ubuntu 24.04 컨테이너(4 vCPU, 메모리 16GB, swap 없음, cgroup v1)에서 root로 진행했다. 리눅스 서버라면 같은 명령으로 재현할 수 있고, macOS에는 `/proc`가 없어 실행할 수 없다.

## 패키지 설치

sysstat(`sar`, `pidstat`), iproute2(`nstat`, `ss`), 부하 발생기 stress-ng를 설치한다.

```bash
sudo apt-get update
sudo apt-get install -y sysstat iproute2 stress-ng
```

설치 버전은 sysstat 12.6.1이었다. 버전에 따라 `sar` 출력 열 이름이 조금 다를 수 있다.

## sar 상시 수집 켜기

`sar -f`로 과거 시점을 다시 보려면 sysstat 수집기가 미리 돌고 있어야 한다. Ubuntu는 설치 직후 수집이 꺼져 있다.

```bash
sudo sed -i 's/^ENABLED="false"/ENABLED="true"/' /etc/default/sysstat
sudo systemctl enable --now sysstat
```

기본 수집 주기는 systemd timer(`sysstat-collect.timer`)가 정하며 10분이다. 장애 분석에는 너무 길어서 1분 정도로 줄이는 경우가 많다.

```bash
sudo systemctl edit sysstat-collect.timer
# [Timer]
# OnCalendar=
# OnCalendar=*:*:00
```

## below 설치 (이론 문서용, 이 핸즈온에서는 실행하지 않음)

below는 cgroup v2가 필요하다. Fedora와 Amazon Linux 2023은 패키지가 있고 Ubuntu는 소스 빌드다.

```bash
# Fedora / Amazon Linux 2023
sudo dnf install -y below
sudo systemctl enable --now below

# Ubuntu: 빌드 의존성 설치 후 cargo로 빌드
sudo apt-get install -y build-essential clang libelf-dev libssl-dev m4 pkg-config zlib1g-dev
cargo install below
```

cgroup 버전은 아래 명령으로 확인한다. `cgroup2fs`가 나오면 v2다.

```bash
stat -fc %T /sys/fs/cgroup
```

## 스냅샷 diff 스크립트 실행 준비

[scripts/snapdiff.py](../scripts/snapdiff.py)는 표준 라이브러리만 쓰므로 `python3`로 바로 실행한다. 다른 프로세스의 `/proc/<pid>/io`를 읽으려면 root가 필요한데, `uv`는 보통 `~/.local/bin`에 있어 `sudo`의 PATH에서 찾지 못하므로 `sudo python3`로 실행한다.

```bash
cd computer_science/linux_snapshot_troubleshooting
sudo python3 scripts/snapdiff.py -i 5 -c 3
```

## 정리

stress-ng가 쓴 임시 파일은 종료 시 지워진다. sar 수집을 다시 끄려면 아래 명령을 쓴다.

```bash
sudo systemctl disable --now sysstat
```
