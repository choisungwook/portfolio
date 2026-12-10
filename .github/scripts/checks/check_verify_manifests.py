"""product마다 verify.json이 있고 형식이 맞는지 본다.

verify.json이 없는 product는 agent가 고친 뒤 무엇을 돌려야 하는지 알 수 없다.
이 검사가 생기기 전부터 없던 product는 verify-baseline.json에 적혀 있고, 그 목록은
줄어들기만 한다. 새 product와 manifest를 얻은 product는 목록에 둘 수 없다.
"""

import json
import sys
from pathlib import Path

from common import REPO_ROOT, Report, git

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verify_manifest import MANIFEST_NAME, ManifestError, load_manifest  # noqa: E402

BASELINE = Path(__file__).with_name("verify-baseline.json")
BASELINE_PATH = BASELINE.relative_to(REPO_ROOT).as_posix()


def product_dirs() -> list[str]:
  """추적 중인 파일이 있는 product 디렉터리 이름."""
  tracked = git("ls-files", "product").splitlines()
  return sorted({path.split("/")[1] for path in tracked if path.count("/") >= 2})


def main() -> None:
  """모든 verify.json의 형식과 product별 유무를 검사한다."""
  report = Report()
  for tracked in git("ls-files", f"*{MANIFEST_NAME}").splitlines():
    if Path(tracked).name != MANIFEST_NAME:
      continue
    try:
      load_manifest(REPO_ROOT / Path(tracked).parent)
    except ManifestError as error:
      report.add(tracked, f"{error}. 형식은 .github/scripts/verify_manifest.py에 있음")
  missing_allowed = set(json.loads(BASELINE.read_text(encoding="utf-8"))["without_manifest"])
  products = product_dirs()
  for product in products:
    has_manifest = (REPO_ROOT / "product" / product / MANIFEST_NAME).is_file()
    if not has_manifest and product not in missing_allowed:
      report.add(f"product/{product}", f"{MANIFEST_NAME}을 만들 것. 타입 검사와 테스트 명령을 steps에 적고 verify.py로 돌려 볼 것")
    if has_manifest and product in missing_allowed:
      report.add(BASELINE_PATH, f"{product}에 {MANIFEST_NAME}이 생겼으니 without_manifest에서 지울 것")
  for stale in sorted(missing_allowed - set(products)):
    report.add(BASELINE_PATH, f"{stale}은 없는 product이니 without_manifest에서 지울 것")
  report.exit()


if __name__ == "__main__":
  main()
