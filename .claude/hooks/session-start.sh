#!/bin/bash
# 클라우드 세션은 매번 새로 clone한 컨테이너에서 시작한다. commit 전 검사(.githooks)가 꺼진 채라
# 첫 commit이 require-commit-hooks.sh에 차단되므로 시작할 때 켠다. 로컬은 사용자가 고른 hooksPath를 건드리지 않는다.
[[ "$CLAUDE_CODE_REMOTE" == "true" ]] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
git config --local core.hooksPath .githooks
# PostToolUse의 custom lint가 쓰는 ast-grep. 실패해도 세션은 시작하고, PR의 같은 검사가 대신 잡는다.
command -v ast-grep >/dev/null || uv tool install --quiet ast-grep-cli==0.51.3 >/dev/null 2>&1 || true
exit 0
