# 시나리오 2. Change Calendar 정의와 등록

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | "지금 변경해도 되는 시간인가"를 OPEN 또는 CLOSED로 답하는 캘린더를 등록 |
| 쓰는 도구 | Systems Manager 콘솔, `aws ssm create-document`, `update-document`, `get-calendar-state` |
| 입력 | [examples/empty-calendar.ics](../examples/empty-calendar.ics), [examples/peak-event-calendar.ics](../examples/peak-event-calendar.ics) |
| 작업 | 1 빈 캘린더 등록 → 2 상태 조회 → 3 이벤트 추가 → 4 미래 시각 조회 → 5 반복 이벤트 조회 |
| 달성할 것 | 캘린더가 iCalendar 본문을 담은 SSM document라는 점과, 이벤트가 상태를 뒤집는 규칙을 응답으로 확인합니다 |

## Change Calendar는 일정표가 아니라 상태를 답하는 문서

Change Calendar는 Google Calendar처럼 일정을 보여 주는 도구로 보이지만, 시스템이 쓰는 값은 일정이 아니라 `OPEN`과 `CLOSED` 두 상태입니다. 캘린더에 이벤트를 등록하면 그 시간 동안 상태가 뒤집히고, 다른 서비스는 `GetCalendarState` API로 "지금 상태"만 묻습니다.

Systems Manager는 캘린더를 별도 리소스로 두지 않고 `ChangeCalendar` 타입의 SSM document로 저장합니다. 본문은 iCalendar 2.0(RFC 5545) 텍스트입니다. 그래서 캘린더를 등록하는 API는 `CreateDocument`이고, 이벤트를 추가하는 API는 `UpdateDocument`입니다. 이벤트 하나를 추가하는 전용 API는 없고, 본문 전체를 새 버전으로 교체합니다.

Change Calendar가 다루지 않는 것도 분명합니다. 캘린더는 상태를 답할 뿐 변경을 직접 막지 않습니다. 막는 주체는 상태를 조회하는 쪽(Automation runbook, 배포 파이프라인)입니다. 조회하지 않는 작업은 CLOSED 시간에도 그대로 실행됩니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| 캘린더 타입 | 이벤트가 없는 시간의 기본 상태. 본문의 `X-CALENDAR-TYPE` 값 | `DEFAULT_OPEN` |
| `DEFAULT_OPEN` | 평소 OPEN, 이벤트 시간에만 CLOSED | 피크 시간대에만 변경을 막는 `peak-event-calendar` |
| `DEFAULT_CLOSED` | 평소 CLOSED, 이벤트 시간에만 OPEN | 정해진 작업 시간에만 변경을 여는 캘린더 |
| 캘린더 이벤트 | 상태를 뒤집는 시간 구간. 본문의 `VEVENT` 블록 | `ticket-open-prescale`, `friday-night-sale` |
| 상태 전환 | OPEN과 CLOSED 사이의 변화. 이벤트 시작과 종료 시각에 일어납니다 | 03:00Z CLOSED, 03:12Z OPEN |
| `NextTransitionTime` | 다음 상태 전환 시각 | `2026-12-19T03:00:00Z` |
| Advisory 이벤트 | 콘솔에 표시만 되고 상태를 바꾸지 않는 이벤트 | 이 실습에서는 쓰지 않습니다 |

## 변경 금지 시간을 시스템이 답해야 하는 이유

변경 금지 시간이 위키나 공지 채널에만 있으면 사람은 지킬 수 있어도 자동화는 지키지 못합니다. 예약된 배치, 야간 패치, 배포 파이프라인은 공지를 읽지 않기 때문입니다. 금지 시간을 API가 답하는 값으로 만들면 자동화가 실행 직전에 같은 기준을 조회할 수 있고, 금지 시간이 바뀌어도 캘린더 한 곳만 고치면 됩니다.

이 핸즈온은 같은 캘린더를 반대 방향으로도 씁니다. "CLOSED로 바뀌는 순간"을 신호로 삼아 미리 용량을 늘리는 것입니다. 변경을 막아야 하는 피크 시간과 용량을 늘려야 하는 시간이 대부분 겹치기 때문에 캘린더 하나로 두 가지를 함께 다룹니다.

## 같은 일을 하는 다른 방법

| 방법 | 기준 시간이 있는 곳 | 여러 자동화가 같은 기준을 쓰는가 | 한계 |
| --- | --- | --- | --- |
| Change Calendar | SSM document 한 곳 | `GetCalendarState` 한 번으로 공유 | 상태가 두 가지뿐이고, 어느 이벤트 때문인지 API가 알려 주지 않습니다 |
| EventBridge Scheduler | 일정마다 schedule 하나 | 일정마다 대상을 따로 연결 | "지금 금지 시간인가"를 조회하는 API가 없습니다 |
| 파이프라인 안의 cron 조건 | 파이프라인 코드 | 파이프라인마다 복사 | 금지 시간이 바뀌면 모든 파이프라인을 고쳐야 합니다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| SSM document(`ChangeCalendar`) | iCalendar 본문과 버전을 보관합니다 |
| `X-CALENDAR-TYPE` | 이벤트가 없을 때의 기본 상태를 정합니다 |
| `VEVENT` | 기본 상태를 뒤집는 시간 구간입니다. `RRULE`로 반복을 정합니다 |
| `GetCalendarState` | 지정한 시각의 상태와 다음 전환 시각을 계산해 돌려줍니다 |

## 흐름

캘린더 본문을 등록한 뒤 조회 시각에 따라 상태가 계산되는 과정입니다.

```mermaid
flowchart LR
  ics["iCalendar 본문<br/>X-CALENDAR-TYPE + VEVENT"] -->|"CreateDocument / UpdateDocument"| doc[("SSM document<br/>peak-event-calendar")]
  caller["조회하는 쪽<br/>CLI, runbook, Lambda"] -->|"GetCalendarState(AtTime)"| doc
  doc -->|"이벤트 밖"| open["OPEN"]
  doc -->|"이벤트 안"| closed["CLOSED"]
```

## AWS 콘솔 예제

콘솔은 iCalendar 본문을 대신 작성해 줍니다. 아래 화면 순서는 공식 문서[1], [2] 기준이며, 이 문서의 출력은 모두 뒤의 API 예제에서 얻은 값입니다.

### 1. 캘린더 생성

**Systems Manager** → **Change Calendar** → **Create calendar**에서 이름을 `peak-event-calendar`로 입력하고 **Calendar type**을 **Open by default**로 고른 뒤 **Create calendar**를 누릅니다. **Open by default**가 `DEFAULT_OPEN`에 해당합니다.

### 2. 이벤트 생성

캘린더 상세 화면의 **Create event**에서 이벤트 이름, 시작과 종료 시각, **Schedule time zone**을 입력합니다. time zone의 기본값은 UTC입니다. **Recurrence**를 켜면 일, 주, 월 단위 반복을 정할 수 있고, **Advisory**를 체크한 이벤트는 캘린더에 표시만 되고 상태를 바꾸지 않습니다.

이벤트는 시작 시각보다 15분 이상 앞서 등록합니다. 그 이유는 [시나리오 3](3-state-change-event.md)에서 다룹니다.

## API 예제

명령은 저장소 루트에서 시작합니다.

### 1. 이벤트가 없는 캘린더 등록

콘솔이 만드는 것과 같은 본문을 파일로 두고 `CreateDocument`를 호출합니다. `--document-type ChangeCalendar`가 이 문서를 캘린더로 만들고, `--document-format TEXT`는 본문이 JSON이나 YAML이 아니라 iCalendar 텍스트임을 알립니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
cat examples/empty-calendar.ics
aws ssm create-document \
  --name peak-event-calendar \
  --document-type ChangeCalendar \
  --document-format TEXT \
  --content file://examples/empty-calendar.ics \
  --query 'DocumentDescription.{Name:Name,Type:DocumentType,Format:DocumentFormat,Status:Status,Version:DocumentVersion}'
```

```text
BEGIN:VCALENDAR
PRODID:-//AWS//Change Calendar 1.0//EN
VERSION:2.0
X-CALENDAR-TYPE:DEFAULT_OPEN
X-WR-CALDESC:peak event calendar
BEGIN:VTODO
DTSTAMP:20261219T000000Z
UID:3b5af39a-d0b3-4049-a839-d7bb8af01f92
SUMMARY:Add events to this calendar.
END:VTODO
END:VCALENDAR
{
    "Name": "peak-event-calendar",
    "Type": "ChangeCalendar",
    "Format": "TEXT",
    "Status": "Creating",
    "Version": "1"
}
```

`X-CALENDAR-TYPE`이 기본 상태를 정하고 `X-WR-CALDESC`는 콘솔에 표시되는 설명입니다. `VTODO` 블록은 콘솔이 빈 캘린더에 넣는 자리 표시이며 상태 계산에 쓰이지 않습니다. `X-CALENDAR-TYPE` 줄을 뺀 본문도 등록되었고 그 캘린더는 `OPEN`을 돌려주었습니다. 기본 상태를 빠뜨려도 오류가 나지 않으므로 `DEFAULT_CLOSED`를 의도했다면 등록 직후 상태를 조회해 확인해야 합니다.

### 2. 현재 상태 조회

`GetCalendarState`에 캘린더 이름만 넘기면 현재 시각의 상태를 계산합니다.

```bash
aws ssm get-calendar-state --calendar-names peak-event-calendar
```

```text
{
    "State": "OPEN",
    "AtTime": "2026-12-19T02:25:47Z"
}
```

이벤트가 하나도 없어 전환할 시점이 없으므로 `NextTransitionTime` 필드가 응답에 없습니다. `AtTime`은 조회한 시각이라 실행할 때마다 달라집니다.

### 3. 이벤트 2개를 담은 본문으로 교체

지금부터 20분 뒤에 시작해 12분 동안 이어지는 단발 이벤트와, 매주 금요일 19:30~22:00(KST)에 반복되는 이벤트를 넣습니다. 단발 이벤트의 시각은 실행 시점에 맞춰 계산하고, 본문 전체를 새 버전으로 올립니다.

```bash
START=$(date -u -v+20M +%Y%m%dT%H%M00Z)
END=$(date -u -v+32M +%Y%m%dT%H%M00Z)
cat > /tmp/peak-event-calendar.ics <<EOF
BEGIN:VCALENDAR
PRODID:-//AWS//Change Calendar 1.0//EN
VERSION:2.0
X-CALENDAR-TYPE:DEFAULT_OPEN
X-WR-CALDESC:peak event calendar
BEGIN:VEVENT
DTSTAMP:$(date -u +%Y%m%dT%H%M%SZ)
UID:11111111-1111-4111-8111-111111111111
SEQUENCE:0
SUMMARY:ticket-open-prescale
DTSTART:$START
DTEND:$END
END:VEVENT
BEGIN:VEVENT
DTSTAMP:$(date -u +%Y%m%dT%H%M%SZ)
UID:22222222-2222-4222-8222-222222222222
SEQUENCE:0
SUMMARY:friday-night-sale
DTSTART;TZID=Asia/Seoul:20261225T193000
DTEND;TZID=Asia/Seoul:20261225T220000
RRULE:FREQ=WEEKLY;BYDAY=FR
END:VEVENT
END:VCALENDAR
EOF
aws ssm update-document \
  --name peak-event-calendar \
  --document-version '$LATEST' \
  --document-format TEXT \
  --content file:///tmp/peak-event-calendar.ics \
  --query 'DocumentDescription.{Version:DocumentVersion,Default:DefaultVersion,Status:Status}'
aws ssm update-document-default-version --name peak-event-calendar --document-version 2 --query Description.DefaultVersion
```

```text
{
    "Version": "2",
    "Default": "1",
    "Status": "Updating"
}
"2"
```

`UpdateDocument`는 새 버전을 만들 뿐 default 버전을 옮기지 않으므로 `UpdateDocumentDefaultVersion`을 이어서 호출했습니다. 다만 default 버전을 옮기기 전에 조회한 `GetCalendarState`도 이미 새 이벤트의 시작 시각을 `NextTransitionTime`으로 돌려주었습니다. 캘린더 상태 계산이 default 버전을 기다리지 않는 것으로 보이므로, 검토용 초안을 새 버전으로 올려 두는 방식은 캘린더에서 통하지 않습니다.

`UID`는 이벤트마다 고유해야 하고, `TZID`를 붙인 시각은 그 time zone으로 해석됩니다. 저장소의 [examples/peak-event-calendar.ics](../examples/peak-event-calendar.ics)는 아래 출력을 얻을 때 쓴 본문으로, 단발 이벤트가 03:00Z~03:12Z로 고정되어 있습니다.

### 4. 미래 시각의 상태를 미리 조회

`--at-time`은 그 시각의 상태를 계산합니다. 전환을 기다리지 않고 이벤트가 의도한 구간에 들어갔는지 검증할 수 있습니다. 이벤트 등록 직후의 현재 상태와 이벤트 중간 시각(03:05Z)의 상태를 차례로 조회합니다.

```bash
aws ssm get-calendar-state --calendar-names peak-event-calendar
aws ssm get-calendar-state --calendar-names peak-event-calendar --at-time 2026-12-19T03:05:00Z
```

```text
{
    "State": "OPEN",
    "AtTime": "2026-12-19T02:26:15Z",
    "NextTransitionTime": "2026-12-19T03:00:00Z"
}
{
    "State": "CLOSED",
    "AtTime": "2026-12-19T03:05:00Z",
    "NextTransitionTime": "2026-12-19T03:12:00Z"
}
```

현재는 OPEN이고 다음 전환이 이벤트 시작 시각입니다. 이벤트 안에서는 CLOSED이고 다음 전환이 종료 시각입니다. 독자의 환경에서는 3단계에서 계산한 `START`와 `END` 사이의 시각을 넣습니다.

### 5. 반복 이벤트와 time zone 확인

`RRULE:FREQ=WEEKLY;BYDAY=FR`가 첫 주 이후에도 적용되는지, `TZID=Asia/Seoul`이 UTC로 올바르게 변환되는지를 금요일 20:00(KST) 두 번과 토요일 20:00(KST)으로 확인합니다.

```bash
aws ssm get-calendar-state --calendar-names peak-event-calendar --at-time 2026-12-25T20:00:00+09:00
aws ssm get-calendar-state --calendar-names peak-event-calendar --at-time 2027-01-01T20:00:00+09:00
aws ssm get-calendar-state --calendar-names peak-event-calendar --at-time 2026-12-26T20:00:00+09:00
```

```text
{
    "State": "CLOSED",
    "AtTime": "2026-12-25T11:00:00Z",
    "NextTransitionTime": "2026-12-25T13:00:00Z"
}
{
    "State": "CLOSED",
    "AtTime": "2027-01-01T11:00:00Z",
    "NextTransitionTime": "2027-01-01T13:00:00Z"
}
{
    "State": "OPEN",
    "AtTime": "2026-12-26T11:00:00Z",
    "NextTransitionTime": "2027-01-01T10:30:00Z"
}
```

금요일 두 번은 CLOSED이고 종료 시각 22:00(KST)이 `13:00:00Z`로 나옵니다. 토요일은 OPEN이고 다음 전환이 그다음 금요일 19:30(KST)인 `10:30:00Z`입니다. 응답은 항상 UTC이므로 KST 기준 일정은 9시간을 빼서 대조합니다.

## 부록. 실무에서 얻는 것

- 캘린더를 여러 개 넘기면 하나라도 CLOSED일 때 CLOSED가 반환됩니다. `DEFAULT_CLOSED` 캘린더를 임시로 만들어 `peak-event-calendar`와 함께 조회하니 `CLOSED`가 나왔습니다. 팀별 캘린더와 전사 캘린더를 나눠 두고 조회할 때 묶는 구성이 이 규칙으로 가능합니다.
- 이벤트를 추가하는 API가 없어 본문 전체를 교체합니다. 두 사람이 동시에 수정하면 나중에 올린 본문이 앞선 수정을 덮어씁니다. 본문을 Git에 두고 한 경로로만 올리는 편이 안전합니다.
- 다른 계정이 공유한 캘린더는 읽기 전용이고, 그 캘린더의 상태 전환 이벤트는 EventBridge로 전달되지 않습니다[3]. 이벤트 기반 자동화는 캘린더를 소유한 계정에 둡니다.
- 콘솔은 Google Calendar, Outlook, iCloud에서 내보낸 `.ics` 파일을 가져올 수 있고, 캘린더당 가져온 파일의 합계는 64KB로 제한됩니다[4].

## 참고 문서

1. [Creating a change calendar](https://docs.aws.amazon.com/systems-manager/latest/userguide/change-calendar-create.html)
2. [Creating a Change Calendar event](https://docs.aws.amazon.com/systems-manager/latest/userguide/change-calendar-create-event.html)
3. [AWS Systems Manager Change Calendar](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-change-calendar.html)
4. [Importing and managing events from third-party calendars](https://docs.aws.amazon.com/systems-manager/latest/userguide/third-party-events.html)
