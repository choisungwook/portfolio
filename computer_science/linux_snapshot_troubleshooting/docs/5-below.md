# 5. below로 과거 시점의 프로세스 상태 재생 (이론)

이 문서는 실습하지 않았다. below는 cgroup v2가 필요한데 이 핸즈온 컨테이너는 cgroup v1이었다. 명령은 below 공식 문서에 있는 형태만 옮겼고 출력은 싣지 않았다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 시스템·cgroup·프로세스 단위 카운터를 상시 기록해 두고, 장애가 끝난 뒤 특정 시각의 상태를 `top`처럼 다시 보거나 구간을 잘라 내보냄 |
| 쓰는 도구 | `below` (systemd 서비스로 기록, `live`, `replay`, `dump`, `snapshot`) |
| 입력 | 상시 기록 데이터(`/var/log/below/store`) |
| 작업 | 1. 기록 서비스 켜기 → 2. 과거 시점 replay → 3. 구간 dump |
| 달성할 것 | sar의 "과거 재생"과 pidstat의 "프로세스 단위"를 한 도구로 얻는 구조를 이해 |

## below가 메우는 빈칸

앞 시나리오에서 본 도구들은 서로 빈칸이 있다. `sar`는 과거를 기록하지만 시스템 전체 값만 있고, `pidstat`과 snapdiff.py는 프로세스 단위지만 지금 이 순간만 본다. 새벽 3시에 30초 동안 디스크 지연이 있었다면, 아침에 sar로 그 구간의 `await` 상승은 확인할 수 있어도 누가 썼는지는 알 수 없다.

below는 Meta가 만든 도구로, 이 빈칸을 채우려고 시스템·cgroup·프로세스 카운터를 일정 간격으로 스냅샷 찍어 압축 저장해 둔다. 이후 `below replay`로 그 시각의 화면을 `top`처럼 탐색하고, `below dump`로 구간 데이터를 CSV·JSON으로 내보낸다. 원리는 [1번 시나리오](1-snapshot-diff-concept.md)의 스냅샷 diff와 같고, 차이는 스냅샷을 디스크에 남긴다는 점과 cgroup을 1급 단위로 다룬다는 점이다. 컨테이너와 systemd 서비스가 모두 cgroup이므로 "어느 서비스가"를 PID 없이 바로 물을 수 있다.

### 용어

| 용어 | 뜻 |
|---|---|
| record | 백그라운드에서 스냅샷을 찍어 저장하는 동작. 보통 `below` systemd 서비스가 수행 |
| store | 기록이 저장되는 디렉터리. 기본값 `/var/log/below/store` (`/etc/below/below.conf`의 `store_dir`) |
| live | 기록 없이 지금 상태를 보는 TUI |
| replay | 저장된 기록에서 특정 시각의 상태를 TUI로 탐색 |
| dump | 구간 데이터를 `json`, `csv`, `openmetrics` 형식으로 출력 |
| snapshot | 과거 데이터를 다른 서버에서 replay할 수 있는 파일로 묶음 |

## 도구 비교

| 항목 | sar | pidstat | below | atop |
|---|---|---|---|---|
| 과거 재생 | O | X | O | O (`atop -w`로 기록, `-r`로 재생) |
| 프로세스 단위 | X | O | O | O |
| cgroup 단위 | X | X | O (cgroup v2) | 일부 |
| 출력 내보내기 | `sadf`로 CSV·JSON | 텍스트 | `dump -O json/csv/openmetrics` | `atopsar`, 텍스트 |
| 설치 | 대부분 기본 패키지 | sysstat 포함 | Fedora·AL2023 패키지, Ubuntu는 소스 빌드 | 대부분 패키지 |
| 요구 사항 | 없음 | 없음 | cgroup v2, root | 없음 |

sar는 이미 깔려 있는 경우가 많아 첫 확인용으로, below는 cgroup v2 환경에서 장애 뒤 원인 프로세스나 서비스를 찾아야 할 때 쓴다. cgroup v1이 남아 있는 서버라면 같은 역할을 atop이 맡는다.

## 흐름

기록 서비스가 남긴 스냅샷을 장애 이후 꺼내 보는 순서다.

```mermaid
sequenceDiagram
  participant K as 커널 카운터
  participant R as below 서비스 (record)
  participant S as /var/log/below/store
  participant U as 운영자
  loop 일정 간격
    R->>K: 시스템·cgroup·프로세스 카운터 읽기
    R->>S: 스냅샷 압축 저장
  end
  Note over U: 장애 종료 후
  U->>S: below replay -t "3h ago"
  U->>S: below dump process -b ... -e ...
  S-->>U: 구간별 초당 값 (CSV·JSON)
```

## 사용 예 (실행하지 않음)

설치는 [setup.md](setup.md#below-설치-이론-문서용-이-핸즈온에서는-실행하지-않음)를 따른다.

### 1. 기록 서비스 켜기

장애가 나기 전에 켜 두어야 한다. 기록이 없으면 replay할 데이터도 없다.

```bash
sudo systemctl enable --now below
```

### 2. 과거 시점 replay

`-t`에는 `"3m ago"` 같은 상대 시각을 쓴다. TUI에서 cgroup 트리를 펼치거나 프로세스 화면으로 바꿔 그 시각의 IO·메모리·CPU 순위를 본다.

```bash
sudo below replay -t "3h ago"
```

### 3. 구간 dump로 상위 프로세스 내보내기

`-b`, `-e`로 구간을 정하고 `-s`로 정렬 기준 필드, `--rsort`로 내림차순, `--top`으로 개수를 정한다. 문서에 예시된 필드는 `cpu_total`이며, 디스크·메모리 필드 이름은 `below dump process --help`로 확인한다.

```bash
below dump process -b "10:00" -e "10:10" -O json -s cpu_total --rsort --top 5
below dump system -b "10:00" -e "10:10" -O csv
```

## 부록. 실무에서 얻는 것

- below와 atop의 가치는 장애가 나기 전에 켜 두었을 때만 생긴다. 장애 뒤에 설치하면 sar나 pidstat과 다르지 않다.
- 기록 간격과 보관 기간은 디스크 사용량과 맞바꾼다. 프로세스가 많은 서버는 스냅샷 하나가 커지므로 store 디렉터리 용량을 모니터링 대상에 넣는다.
- 컨테이너 환경에서는 PID보다 cgroup 단위가 원인을 찾는 데 빠르다. Kubernetes 노드라면 pod마다 cgroup이 있으므로 below의 cgroup 화면에서 pod 단위 IO와 메모리 압박(PSI)을 바로 비교할 수 있다.

## 참고 문서

1. [below README](https://github.com/facebookincubator/below)
2. [below dump 문서](https://github.com/facebookincubator/below/blob/main/docs/below_dump.md)
3. [below 설정 문서](https://github.com/facebookincubator/below/blob/main/docs/below_config.md)
