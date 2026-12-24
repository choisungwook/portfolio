"""verify.py와 verify_manifest.py의 동작. 모든 product의 검증이 이 둘을 지나므로 따로 지킨다."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import verify  # noqa: E402
from verify_manifest import ManifestError, Step, load_manifest  # noqa: E402

VALID = {"steps": [{"name": "test", "layer": "test", "run": "true"}]}


def manifest_error(content: object) -> str | None:
  """content를 verify.json으로 쓰고 읽었을 때의 오류 메시지. 통과하면 None이다."""
  with tempfile.TemporaryDirectory() as directory:
    Path(directory, "verify.json").write_text(json.dumps(content), encoding="utf-8")
    try:
      load_manifest(Path(directory))
    except ManifestError as error:
      return str(error)
  return None


class ManifestTest(unittest.TestCase):
  """잘못된 manifest는 읽는 시점에 거부된다."""

  def test_valid_manifest_loads(self) -> None:
    """최소 형식은 통과한다."""
    self.assertIsNone(manifest_error(VALID))

  def test_rejected_shapes(self) -> None:
    """빠지거나 틀린 값마다 거부된다."""
    step = VALID["steps"][0]
    rejected = [
      {},
      {"steps": []},
      {"steps": [{**step, "layer": "lint"}]},
      {"steps": [{**step, "run": " "}]},
      {"steps": [{**step, "tier": "slow"}]},
      {"steps": [{**step, "tier": "full"}]},
      {"steps": [step, step]},
      {"steps": [{**step, "timeout": 1}]},
      {**VALID, "cwd": ".."},
      {**VALID, "node": 24},
      {**VALID, "extra": 1},
    ]
    for content in rejected:
      with self.subTest(content=content):
        self.assertIsNotNone(manifest_error(content))


class StepEnvTest(unittest.TestCase):
  """단계는 자격 증명 없이, 빈 HOME에서 돈다."""

  def test_secrets_removed_and_git_config_kept(self) -> None:
    """자격 증명 이름은 지우고, 이름에 KEY가 든 git 설정 변수는 남긴다."""
    env = {
      "PATH": "/bin",
      "ANTHROPIC_API_KEY": "x",
      "AWS_PROFILE": "x",
      "GITHUB_TOKEN": "x",
      "DB_PASSWORD": "x",
      "GIT_CONFIG_COUNT": "1",
      "GIT_CONFIG_KEY_0": "user.name",
      "GIT_CONFIG_VALUE_0": "t",
    }
    cleaned = verify.step_env(env, Step(name="t", layer="test", run="true", env={"EXTRA": "1"}), Path("/tmp/empty-home"))
    for name in ["ANTHROPIC_API_KEY", "AWS_PROFILE", "GITHUB_TOKEN", "DB_PASSWORD"]:
      self.assertNotIn(name, cleaned)
    for name in ["PATH", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0", "EXTRA"]:
      self.assertIn(name, cleaned)
    self.assertEqual(cleaned["HOME"], "/tmp/empty-home")


class TargetTest(unittest.TestCase):
  """대상을 못 찾으면 통과가 아니라 실패다."""

  def run_verify(self, *arguments: str, cwd: Path = verify.REPO_ROOT) -> int:
    """verify.py를 실행하고 종료 코드를 돌려준다."""
    script = Path(verify.__file__)
    return subprocess.run([sys.executable, str(script), *arguments], cwd=cwd, capture_output=True, timeout=60, check=False).returncode

  def test_bad_targets_fail(self) -> None:
    """없는 경로, 저장소 밖 경로, 없는 base, 맞는 단계가 없는 조건은 0이 아니다."""
    cases = [
      ["product/no-such-product"],
      ["/tmp"],
      ["--changed", "--base", "origin/no-such-ref"],
      ["product/akbun-tubespike", "--step", "no-such-step", "--no-setup"],
      [],
    ]
    for arguments in cases:
      with self.subTest(arguments=arguments):
        self.assertNotEqual(self.run_verify(*arguments), 0)

  def test_file_inside_workspace_finds_its_manifest(self) -> None:
    """workspace 안의 경로는 가장 가까운 verify.json의 디렉터리로 간다."""
    product = verify.REPO_ROOT / "product" / "akbun-tubespike"
    self.assertEqual(verify.manifest_dir_of(product / "workspace"), product)


if __name__ == "__main__":
  unittest.main()
