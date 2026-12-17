# Pod-level resources와 in-place Pod-level resize 핸즈온 (three.js 3D 학습지 포함)

- Branch: claude/vigilant-pasteur-47omwu
- Workspace: kubernetes/pod-level-resources

## 실행 계획

- [x] 1. v1.38.0 kind 클러스터 구성 (세션 컨테이너에서 node 이미지를 직접 조립)
- [x] 2. manifests, scripts 작성과 실측 (예산 공유, validation, resize 확대·Deferred·메모리 축소)
- [x] 3. check_manifests.py가 Pod-level resources를 인정하도록 수정
- [x] 4. docs 작성 (setup, 1 기능 지도, 2 Pod-level resources, 3 in-place resize, 4 3D 자료, troubleshooting)
- [x] 5. viz/index.html (three.js) 작성과 브라우저 검증, 스크린샷을 imgs/에 저장
- [x] 6. mermaid 렌더링 검사, 링크 검사
- [x] 7. knowledge 기록, 루트 README 목차 추가

## 다음 세션이 알아야 할 것

- 실측 환경은 cgroup v1이다. 세션 컨테이너에 CAP_SYS_RESOURCE가 없어 runc 래퍼로 음수 oom_score_adj를 0으로 바꿨다. 독자 환경(cgroup v2)과 다른 점은 troubleshooting과 knowledge에 적는다.
- Docker Hub에 kindest/node:v1.38.0이 아직 없다(최신 v1.37.0). setup은 `kind build node-image --type release v1.38.0`을 안내하지만 이 세션에서는 proxy 때문에 그 명령을 끝까지 검증하지 못했다.
- commit, push, PR은 사용자가 요청할 때만 한다. 구현과 검증은 끝났고 commit 전이다.
- PR 직전 서브에이전트 리뷰(code-review.md)는 아직 하지 않았다.
