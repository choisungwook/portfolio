# 트러블슈팅

실습을 만들며 실제로 겪은 문제와 해결 방법입니다.

## zsh에서 변수에 담은 명령이 "command not found"로 실패

증상은 `E="docker compose exec -T"; $E order ...`가 `command not found: docker compose exec -T`로 실패하는 것입니다. bash는 따옴표 없는 변수를 공백으로 나누지만 zsh는 나누지 않아서, 문자열 전체를 명령 이름 하나로 봅니다.

해결 방법은 명령을 변수 대신 함수로 정의하는 것입니다. 그래서 실습은 [lab.sh](../lab.sh)의 `on`, `shop`, `bank`, `fetch` 함수를 씁니다.

## `docker:image_id` selector를 걸었더니 정상 workload도 거부됨

이미지 ID(`sha256:...`)를 `docker:image_id:` 뒤에 넣으면 정상 컨테이너도 `PermissionDenied`를 받습니다. Docker workload attestor의 `docker:image_id`는 이름과 달리 컨테이너 설정의 이미지 이름(이 실습에서는 `spiffe-workload`)입니다. 내용 기반 식별자는 `docker:image_config_digest`이고, 값은 `docker image inspect --format '{{.Id}}'`와 같습니다.

## 미등록 workload가 오류 없이 10초 동안 멈춤

entry가 없는 workload에서 `workload call`을 실행하면 즉시 실패하지 않고 `context deadline exceeded`로 끝납니다. go-spiffe의 `NewX509Source`는 `PermissionDenied`를 entry가 아직 동기화되지 않은 일시적 상태로 보고 재시도하며, [main.go](../workload/main.go#L164)가 10초 제한을 두었기 때문입니다. 원인은 agent 로그의 `No identity issued ... registered=false`로 확인합니다.

## entry를 만든 직후 `no identity issued`

agent는 `sync_interval`(기본 5초)마다 서버에서 entry를 가져옵니다. entry를 만들거나 바꾼 직후에는 5~10초 기다린 뒤 확인합니다. agent를 재시작한 직후 1초 안에 들어온 요청도 같은 오류를 받았습니다.

## federation 설정 후 서버 로그에 `local copy of bundle not found`

`https_spiffe` profile은 bundle endpoint의 서버 인증서를 상대 bundle로 검증하므로, 첫 bundle이 없으면 영원히 갱신하지 못합니다. [6번 시나리오 3단계](6-federation.md#3-서버-사이의-첫-bundle-교환)처럼 `spire-server bundle set`으로 첫 bundle을 넣으면 그 뒤로는 자동으로 갱신됩니다.

## bundle을 교환했는데도 `no X.509 bundle for trust domain`

서버 사이의 bundle 교환만으로는 workload에게 외부 bundle이 전달되지 않습니다. 통신하는 양쪽 entry에 `-federatesWith`를 더해야 합니다. 오류가 어느 trust domain을 말하는지 보면 어느 쪽 entry가 빠졌는지 알 수 있습니다.

## `entry update` 후 다른 설정이 사라짐

`spire-server entry update`는 바꾸지 않을 필드도 모두 다시 지정해야 합니다. `-selector`만 고치려고 `-federatesWith`나 `-x509SVIDTTL`을 빼면 그 값이 지워집니다. 고치기 전에 `entry show`로 현재 값을 확인합니다.

## 서버 컨테이너가 data 디렉터리에 쓰지 못함

`spire-server` 이미지는 UID 1000으로 실행되는데, Docker named volume은 root 소유로 만들어집니다. 실습용 [compose.yaml](../compose.yaml)은 `user: "0:0"`으로 실행해 이 문제를 피했습니다. 운영에서는 volume 권한을 맞추고 root로 실행하지 않습니다.

## 환경을 다시 만든 뒤 agent가 서버를 믿지 못함

`docker compose down -v`로 서버를 지우면 CA가 새로 만들어집니다. `bootstrap/`에 예전 bundle이 남아 있으면 agent는 새 서버 인증서를 검증하지 못합니다. [setup](setup.md#환경-정리)의 정리 명령으로 `bootstrap/` 파일도 함께 지웁니다.

## 복구를 기다리는 `until` 루프가 끝나지 않음

`until on order workload call ... 2>/dev/null | grep -q ' 200 '`는 호출이 성공해도 끝나지 않습니다. `workload`는 Go `log` 패키지로 결과를 stderr에 쓰므로, stderr를 버리면 `grep`이 받는 입력이 없습니다. `2>&1`로 stdout에 합쳐서 넘깁니다.
