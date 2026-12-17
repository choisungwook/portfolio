# 트러블슈팅

## `kindest/node:v1.38.0` 이미지를 받을 수 없음

증상: `kind create cluster --config kind.yaml`이 `kindest/node:v1.38.0: not found`로 실패합니다.

원인: 2026년 12월 17일 기준 Docker Hub의 `kindest/node`는 v1.37.0이 최신입니다.

해결방법: [실습 환경 준비 1단계](./setup.md#1-v1380-node-이미지-준비)의 `kind build node-image --type release v1.38.0 --image kindest/node:v1.38.0`으로 이미지를 만듭니다.

## proxy 뒤에서 `kind build node-image`가 이미지 pull에 실패

증상: build 도중 `proxyconnect tcp: dial tcp 127.0.0.1:<port>: connect: connection refused`가 나오고 `Image build Failed! Failed to pull Images`로 끝납니다.

원인: 호스트의 proxy가 `127.0.0.1`에서 듣고 있으면, build용 컨테이너 안의 containerd는 같은 주소로 proxy에 닿지 못합니다.

해결방법: 이 문서의 출력을 얻은 환경이 여기에 해당해, v1.37.0 node 이미지에 v1.38.0 구성 요소를 얹어 만들었습니다. 순서는 다음과 같습니다.

1. 호스트의 `docker pull`로 `kindest/node:v1.37.0`과 `kubeadm config images list --kubernetes-version v1.38.0`이 출력하는 이미지를 받습니다.
2. `https://dl.k8s.io/v1.38.0/bin/linux/amd64/`에서 `kubelet`, `kubeadm`, `kubectl`을 받습니다.
3. `kindest/node:v1.37.0`을 `--privileged --entrypoint sleep`으로 실행하고, 그 안에서 세 binary를 `/usr/bin/`에 복사하고 `/kind/version`을 `v1.38.0`으로 바꾼 뒤, containerd를 띄워 `docker save`로 만든 tar를 `ctr -n k8s.io images import`로 넣습니다.
4. `docker commit --change 'ENTRYPOINT ["/usr/local/bin/entrypoint","/sbin/init"]'`로 `kindest/node:v1.38.0` 이미지를 만듭니다.

## `kind load docker-image`가 `content digest ... not found`로 실패

증상: `kind load docker-image <이미지> --name plr`이 `ctr: content digest sha256:...: not found`로 끝납니다.

원인: Docker가 containerd image store를 쓰면 `docker save`가 multi-platform index를 내보내는데, 호스트에는 한 platform의 layer만 있습니다.

해결방법: platform을 지정해 내보내고 node의 containerd에 직접 넣습니다. node가 registry에 직접 닿는 환경에서는 이 과정이 필요 없습니다.

```bash
docker save --platform linux/amd64 registry.k8s.io/e2e-test-images/busybox:1.37.0-1 \
  | docker exec -i plr-control-plane ctr -n k8s.io images import --platform linux/amd64 -
```

## cgroup v1 호스트에서 kubelet이 시작하지 않음

증상: `kind create cluster`가 control plane을 기다리다 실패하고, kubelet log에 cgroup v1 관련 오류가 남습니다.

원인: 최근 kubelet은 cgroup v1 node에서 기본적으로 시작을 거부합니다.

해결방법: cgroup v2 호스트를 쓰는 것이 우선입니다. v1 호스트밖에 없으면 `kind.yaml`의 node에 kubelet 설정 patch를 더합니다. 이 문서의 출력은 이 설정을 넣은 cgroup v1 환경에서 얻었습니다.

```yaml
    kubeadmConfigPatches:
      - |
        kind: KubeletConfiguration
        failCgroupV1: false
```

## `runc`가 `failed to update /proc/self/oom_score_adj: Permission denied`로 실패

증상: kubelet은 떠 있는데 static Pod의 sandbox가 만들어지지 않고, kubelet log에 위 오류가 반복됩니다.

원인: 호스트 컨테이너에 `CAP_SYS_RESOURCE`가 없으면 음수 `oom_score_adj`를 쓸 수 없습니다. kubelet은 control plane Pod와 Guaranteed Pod에 음수 값을 지정합니다.

해결방법: capability를 줄 수 있으면 주는 것이 맞습니다. 줄 수 없는 sandbox에서는 node 이미지의 `runc`를 `runc.real`로 옮기고, bundle의 `config.json`에서 음수 `process.oomScoreAdj`를 0으로 바꾼 뒤 `runc.real`을 호출하는 wrapper를 그 자리에 둡니다. 이 문서의 출력을 얻은 환경이 이 방식입니다. OOM 우선순위만 달라지고 cgroup 제한 값에는 영향이 없습니다.

## `pod-cgroup.sh`가 `pod cgroup을 찾지 못했습니다`를 출력

증상: `kube-system`의 etcd나 kube-apiserver를 인자로 주면 위 메시지가 나옵니다.

원인: static Pod의 cgroup 디렉터리 이름은 API에 보이는 mirror Pod의 UID가 아니라 manifest hash로 만들어집니다.

해결방법: API server로 만든 Pod(실습 Pod, CoreDNS 등)에만 씁니다.
