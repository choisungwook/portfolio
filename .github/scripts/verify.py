"""workspace의 verify.json에 적힌 검증 단계를 로컬, 클라우드 세션, CI에서 같은 방식으로 실행한다.

사용 예:
  python3 .github/scripts/verify.py --changed            # 바뀐 파일이 속한 workspace만
  python3 .github/scripts/verify.py product/akbun-taskq   # 지정한 workspace
  python3 .github/scripts/verify.py --list                # manifest가 있는 workspace 목록

단계는 자격 증명을 지운 환경 변수와 빈 HOME에서 돈다. 테스트가 실수로 실제 계정이나
사용자의 데이터 디렉터리에 닿지 않게 하기 위함이다. 형식은 verify_manifest.py에 있다.
"""

import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from verify_manifest import MANIFEST_NAME, REPO_ROOT, Manifest, Step, load_manifest

# 값이 자격 증명인 이름(끝이 _KEY, TOKEN 등)과 실제 계정으로 향하게 하는 접두사. GIT_CONFIG_KEY_0 같은 이름은 남긴다.
SECRET_NAME = re.compile(r"(_KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)$|^(AWS|ANTHROPIC|OPENAI|TAURI_SIGNING)_", re.IGNORECASE)
# 빈 HOME으로 바꿔도 도구가 이미 받아 둔 것을 다시 받지 않도록 원래 위치를 넘겨 준다.
HOME_CACHES = {
  "CARGO_HOME": ".cargo",
  "RUSTUP_HOME": ".rustup",
  "npm_config_cache": ".npm",
  "UV_CACHE_DIR": ".cache/uv",
  "PLAYWRIGHT_BROWSERS_PATH": ".cache/ms-playwright",
}
CACHE_DIR = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "portfolio-verify"
FAILURE_TAIL_LINES = 60


class TargetError(Exception):
  """검증 대상을 정할 수 없다. 조용히 0단계로 통과시키지 않고 실패로 끝낸다."""


def changed_files(base: str) -> list[str]:
  """base와 갈라진 뒤 바뀐 파일과 아직 commit하지 않은 파일의 경로."""
  commands = [
    ["git", "diff", "--name-only", f"{base}...HEAD"],
    ["git", "diff", "--name-only", "HEAD"],
    ["git", "ls-files", "--others", "--exclude-standard"],
  ]
  files: set[str] = set()
  for command in commands:
    result = subprocess.run(command, cwd=REPO_ROOT, capture_output=True, text=True, check=False)
    if result.returncode != 0:
      raise TargetError(f"{' '.join(command)} 실패: {result.stderr.strip()}. --base로 비교할 ref를 지정하거나 git fetch origin master를 먼저 할 것")
    files.update(line for line in result.stdout.splitlines() if line)
  return sorted(files)


def manifest_dir_of(path: Path) -> Path | None:
  """path에서 저장소 루트까지 올라가며 가장 가까운 verify.json의 디렉터리를 찾는다. 저장소 밖 경로는 None이다."""
  current = path if path.is_dir() else path.parent
  if current != REPO_ROOT and REPO_ROOT not in current.parents:
    return None
  while True:
    if (current / MANIFEST_NAME).is_file():
      return current
    if current == REPO_ROOT:
      return None
    current = current.parent


def select_workspaces(args: argparse.Namespace) -> list[Path]:
  """인자가 가리키는 workspace 디렉터리 목록. 중복은 한 번만 남긴다.

  직접 준 경로는 현재 디렉터리 기준이고, verify.json을 찾지 못하면 TargetError다.
  --changed가 고른 파일은 manifest가 없는 곳에 있어도 건너뛴다.
  """
  if args.list or args.all:
    tracked = subprocess.run(["git", "ls-files", f"*{MANIFEST_NAME}"], cwd=REPO_ROOT, capture_output=True, text=True, check=True)
    return sorted({(REPO_ROOT / line).parent for line in tracked.stdout.splitlines() if Path(line).name == MANIFEST_NAME})
  found: set[Path] = set()
  for path in args.paths:
    directory = manifest_dir_of(Path(path).resolve())
    if directory is None:
      raise TargetError(f"{path}: 이 경로나 상위 디렉터리에 {MANIFEST_NAME}이 없음")
    found.add(directory)
  if args.changed:
    found.update(directory for file in changed_files(args.base) if (directory := manifest_dir_of(REPO_ROOT / file)) is not None)
  return sorted(found)


def node_bin_dir(major: str) -> Path | None:
  """요구한 major의 node가 든 디렉터리. PATH의 node가 이미 맞으면 None이다.

  맞지 않으면 npm registry의 node 패키지를 받아 쓴다. nvm 같은 버전 관리자가 없는
  클라우드 컨테이너에서도 npm registry만 열려 있으면 같은 버전으로 돌리기 위함이다.
  """
  current = subprocess.run(["node", "--version"], capture_output=True, text=True, check=False).stdout.strip()
  if current.startswith(f"v{major}."):
    return None
  target = CACHE_DIR / f"node-{major}"
  binary = target / "node_modules" / "node" / "bin" / "node"
  if not binary.is_file():
    target.mkdir(parents=True, exist_ok=True)
    subprocess.run(["npm", "install", "--prefix", str(target), "--no-save", "--no-audit", "--no-fund", f"node@{major}"], check=True, capture_output=True)
  return binary.parent


def base_env(manifest: Manifest) -> dict[str, str]:
  """setup과 단계가 함께 쓰는 환경 변수. 요구한 node를 PATH 앞에 둔다."""
  env = dict(os.environ)
  if manifest.node:
    directory = node_bin_dir(manifest.node)
    if directory:
      env["PATH"] = f"{directory}{os.pathsep}{env['PATH']}"
  return env


def step_env(env: dict[str, str], step: Step, home: Path) -> dict[str, str]:
  """단계용 환경 변수. 자격 증명 이름을 지우고 HOME을 빈 디렉터리로 바꾼다."""
  real_home = Path.home()
  cleaned = {name: value for name, value in env.items() if not SECRET_NAME.search(name)}
  for name, relative in HOME_CACHES.items():
    cleaned.setdefault(name, str(real_home / relative))
  cleaned.update({"HOME": str(home), "USERPROFILE": str(home), "CI": "1"})
  cleaned.update(step.env)
  return cleaned


def setup_fingerprint(manifest: Manifest) -> str:
  """setup 명령과 lock 파일 내용의 해시. 같으면 setup을 다시 돌리지 않는다."""
  digest = hashlib.sha256("\n".join(manifest.setup).encode())
  digest.update((manifest.node or "").encode())
  for lock in sorted(manifest.cwd.rglob("*lock*")):
    if lock.is_file() and "node_modules" not in lock.parts and "target" not in lock.parts and lock.suffix in {".json", ".lock", ".yaml"}:
      digest.update(lock.read_bytes())
  return digest.hexdigest()


def run_logged(command: str, cwd: Path, env: dict[str, str], log: Path, verbose: bool) -> int:
  """명령을 실행하고 출력을 log 파일에 남긴다. verbose면 화면에도 흘린다."""
  with log.open("w", encoding="utf-8") as handle:
    if not verbose:
      return subprocess.run(command, shell=True, cwd=cwd, env=env, stdout=handle, stderr=subprocess.STDOUT, check=False).returncode
    process = subprocess.Popen(command, shell=True, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    assert process.stdout is not None
    for line in process.stdout:
      sys.stdout.write(line)
      handle.write(line)
    return process.wait()


def print_tail(log: Path) -> None:
  """실패한 단계의 마지막 출력만 보여 준다. 전체는 log 파일에 있다."""
  lines = log.read_text(encoding="utf-8", errors="replace").splitlines()
  for line in lines[-FAILURE_TAIL_LINES:]:
    print(f"    {line}")
  print(f"    전체 출력: {log}")


def run_setup(manifest: Manifest, env: dict[str, str], logs: Path, args: argparse.Namespace) -> bool:
  """의존성 설치. lock 파일이 그대로면 건너뛴다."""
  stamp = CACHE_DIR / "setup" / hashlib.sha256(str(manifest.cwd).encode()).hexdigest()
  fingerprint = setup_fingerprint(manifest)
  installed = (manifest.cwd / "node_modules").is_dir() or not (manifest.cwd / "package.json").is_file()
  if not manifest.setup or args.no_setup or (installed and stamp.is_file() and stamp.read_text() == fingerprint):
    return True
  for index, command in enumerate(manifest.setup):
    log = logs / f"setup-{index}.log"
    if run_logged(command, manifest.cwd, env, log, args.verbose) != 0:
      print(f"  FAIL  setup: {command}")
      print_tail(log)
      return False
  stamp.parent.mkdir(parents=True, exist_ok=True)
  stamp.write_text(fingerprint)
  return True


def wanted(step: Step, args: argparse.Namespace) -> bool:
  """이번 실행에서 돌릴 단계인지 본다. full 단계는 --tier full일 때만 돈다."""
  if args.layer and step.layer not in args.layer:
    return False
  if args.step and step.name not in args.step:
    return False
  return step.tier == "fast" or args.tier == "full" or bool(args.step)


def verify_workspace(directory: Path, args: argparse.Namespace) -> list[tuple[str, str, float]]:
  """workspace 하나의 단계를 순서대로 돌리고 (이름, 결과, 초)를 돌려준다."""
  manifest = load_manifest(directory)
  name = directory.relative_to(REPO_ROOT).as_posix()
  logs = CACHE_DIR / "logs" / name.replace("/", "-")
  shutil.rmtree(logs, ignore_errors=True)
  logs.mkdir(parents=True, exist_ok=True)
  print(f"\n== {name}")
  env = base_env(manifest)
  if not run_setup(manifest, env, logs, args):
    return [(f"{name}: setup", "FAIL", 0.0)]
  results = []
  with tempfile.TemporaryDirectory(prefix="verify-home-") as home:
    for step in (step for step in manifest.steps if wanted(step, args)):
      started = time.monotonic()
      log = logs / f"{re.sub(r'[^a-z0-9]+', '-', step.name.lower())}.log"
      code = run_logged(step.run, manifest.cwd, step_env(env, step, Path(home)), log, args.verbose)
      seconds = time.monotonic() - started
      outcome = "ok" if code == 0 else "FAIL"
      print(f"  {outcome:<4}  [{step.layer}] {step.name} ({seconds:.1f}s)")
      if code != 0:
        print_tail(log)
      results.append((f"{name}: {step.name}", outcome, seconds))
  return results


def parse_args() -> argparse.Namespace:
  """명령행 인자."""
  parser = argparse.ArgumentParser(description="workspace의 verify.json 단계를 실행한다")
  parser.add_argument("paths", nargs="*", help="workspace 디렉터리나 그 안의 파일")
  parser.add_argument("--changed", action="store_true", help="base와 달라진 파일이 속한 workspace를 고른다")
  parser.add_argument("--base", default="origin/master", help="--changed의 비교 기준 (기본 origin/master)")
  parser.add_argument("--all", action="store_true", help="manifest가 있는 모든 workspace")
  parser.add_argument("--list", action="store_true", help="실행하지 않고 workspace와 단계만 출력한다")
  parser.add_argument("--layer", action="append", choices=["static", "test", "formal"], help="이 layer의 단계만")
  parser.add_argument("--step", action="append", help="이름이 같은 단계만. full 단계도 이름으로 지정하면 돈다")
  parser.add_argument("--tier", choices=["fast", "full"], default="fast", help="full이면 뮤테이션처럼 오래 걸리는 단계까지")
  parser.add_argument("--no-setup", action="store_true", help="의존성 설치를 건너뛴다")
  parser.add_argument("--verbose", action="store_true", help="단계 출력을 그대로 흘린다")
  return parser.parse_args()


def main() -> None:
  """workspace를 고르고 단계를 돌린 뒤 요약을 출력한다."""
  args = parse_args()
  if not (args.paths or args.changed or args.all or args.list):
    sys.exit("대상이 없음. 경로, --changed, --all 중 하나를 줄 것")
  try:
    workspaces = select_workspaces(args)
  except TargetError as error:
    sys.exit(f"검증 대상을 정하지 못함: {error}")
  if args.list:
    for directory in workspaces:
      print(directory.relative_to(REPO_ROOT).as_posix())
      for step in load_manifest(directory).steps:
        print(f"  [{step.layer}/{step.tier}] {step.name}: {step.run}")
    return
  if not workspaces:
    print(f"바뀐 파일 중 {MANIFEST_NAME}이 있는 workspace에 속한 것이 없음. 이 명령으로 검증한 것은 없다")
    return
  results = [result for directory in workspaces for result in verify_workspace(directory, args)]
  if not results:
    sys.exit("--layer나 --step 조건에 맞는 단계가 하나도 없음. 검증한 것이 없으므로 실패로 끝냄")
  failed = [name for name, outcome, _ in results if outcome != "ok"]
  print(f"\n{len(results) - len(failed)}/{len(results)} 단계 통과" + (f", 실패: {', '.join(failed)}" if failed else ""))
  sys.exit(1 if failed else 0)


if __name__ == "__main__":
  main()
