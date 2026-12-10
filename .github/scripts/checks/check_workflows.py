"""workflow가 빠뜨리면 조용히 틀리는 설정을 본다.

- permissions가 없으면 GITHUB_TOKEN이 저장소 기본 권한(쓰기일 수 있음)을 그대로 받는다.
- tauri-action의 releaseDraft: true는 releases/latest/download/latest.json을 404로 만들어 자동 업데이트가 멈춘다.
"""

import yaml

from common import REPO_ROOT, Report

WORKFLOW_DIR = REPO_ROOT / ".github" / "workflows"


def lacks_permissions(document: dict) -> bool:
  """최상위에도 없고 permissions가 없는 job이 하나라도 있으면 True다."""
  if "permissions" in document:
    return False
  jobs = document.get("jobs") or {}
  return any("permissions" not in job for job in jobs.values() if isinstance(job, dict))


def draft_release_steps(document: dict) -> list[str]:
  """releaseDraft를 켠 step의 이름."""
  found = []
  for job in (document.get("jobs") or {}).values():
    for step in (job.get("steps") or []) if isinstance(job, dict) else []:
      if str((step.get("with") or {}).get("releaseDraft")).lower() == "true":
        found.append(step.get("name") or step.get("uses") or "step")
  return found


def main() -> None:
  """모든 workflow를 검사한다."""
  report = Report()
  for workflow in sorted(WORKFLOW_DIR.glob("*.y*ml")):
    document = yaml.safe_load(workflow.read_text(encoding="utf-8")) or {}
    path = f".github/workflows/{workflow.name}"
    if lacks_permissions(document):
      report.add(path, "최상위나 모든 job에 permissions를 적을 것. 읽기만 하면 contents: read")
    for step in draft_release_steps(document):
      report.add(path, f"{step}: releaseDraft를 켜지 말 것. draft release는 latest.json이 404라 자동 업데이트가 멈춤")
  report.exit()


if __name__ == "__main__":
  main()
