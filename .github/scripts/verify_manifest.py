"""verify.json의 형식. 실행기(verify.py)와 검사(check_verify_manifests.py)가 함께 읽는다.

형식이 틀린 manifest는 읽는 시점에 ManifestError로 거부한다. 읽고 난 뒤의 값은
잘못된 layer나 빈 명령을 가질 수 없다.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, get_args

REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_NAME = "verify.json"

Layer = Literal["static", "test", "formal"]
Tier = Literal["fast", "full"]
MANIFEST_KEYS = {"cwd", "node", "setup", "steps"}
STEP_KEYS = {"name", "layer", "run", "tier", "env"}


class ManifestError(ValueError):
  """verify.json의 내용이 형식에 맞지 않는다."""


@dataclass(frozen=True)
class Step:
  """검증 단계 하나."""

  name: str
  layer: Layer
  run: str
  tier: Tier = "fast"
  env: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Manifest:
  """workspace 하나의 검증 단계 묶음."""

  cwd: Path
  node: str | None
  setup: tuple[str, ...]
  steps: tuple[Step, ...]


def _text(value: object, where: str) -> str:
  """비어 있지 않은 문자열만 통과시킨다."""
  if not isinstance(value, str) or not value.strip():
    raise ManifestError(f"{where}: 비어 있지 않은 문자열이어야 함")
  return value


def _choice(value: object, choices: tuple[str, ...], where: str) -> str:
  """정해진 값 중 하나만 통과시킨다."""
  if value not in choices:
    raise ManifestError(f"{where}: {' | '.join(choices)} 중 하나여야 함")
  return str(value)


def _step(raw: object, where: str) -> Step:
  """step 객체 하나를 읽는다."""
  if not isinstance(raw, dict):
    raise ManifestError(f"{where}: 객체여야 함")
  unknown = set(raw) - STEP_KEYS
  if unknown:
    raise ManifestError(f"{where}: 모르는 키 {sorted(unknown)}")
  env = raw.get("env", {})
  if not isinstance(env, dict) or not all(isinstance(key, str) and isinstance(value, str) for key, value in env.items()):
    raise ManifestError(f"{where}.env: 문자열 값만 가진 객체여야 함")
  return Step(
    name=_text(raw.get("name"), f"{where}.name"),
    layer=_choice(raw.get("layer"), get_args(Layer), f"{where}.layer"),  # type: ignore[arg-type]
    run=_text(raw.get("run"), f"{where}.run"),
    tier=_choice(raw.get("tier", "fast"), get_args(Tier), f"{where}.tier"),  # type: ignore[arg-type]
    env=env,
  )


def load_manifest(directory: Path) -> Manifest:
  """directory의 verify.json을 읽는다. 형식이 틀리면 ManifestError다."""
  path = directory / MANIFEST_NAME
  try:
    raw = json.loads(path.read_text(encoding="utf-8"))
  except json.JSONDecodeError as error:
    raise ManifestError(f"JSON 문법 오류: {error}") from error
  if not isinstance(raw, dict):
    raise ManifestError("최상위는 객체여야 함")
  unknown = set(raw) - MANIFEST_KEYS
  if unknown:
    raise ManifestError(f"모르는 키 {sorted(unknown)}")
  cwd = (directory / _text(raw.get("cwd", "."), "cwd")).resolve()
  if not cwd.is_dir() or directory.resolve() not in [cwd, *cwd.parents]:
    raise ManifestError(f"cwd: {raw.get('cwd')}는 이 디렉터리 안에 있는 디렉터리여야 함")
  node = raw.get("node")
  if node is not None and not (isinstance(node, str) and node.isdigit()):
    raise ManifestError('node: "24"처럼 major 버전 문자열이어야 함')
  setup = raw.get("setup", [])
  steps = raw.get("steps")
  if not isinstance(setup, list) or not isinstance(steps, list) or not steps:
    raise ManifestError("setup은 배열, steps는 비어 있지 않은 배열이어야 함")
  parsed = tuple(_step(step, f"steps[{index}]") for index, step in enumerate(steps))
  names = [step.name for step in parsed]
  if len(set(names)) != len(names):
    raise ManifestError("steps: name이 겹침")
  if not any(step.tier == "fast" for step in parsed):
    raise ManifestError("steps: tier가 fast인 단계가 하나는 있어야 함")
  return Manifest(cwd=cwd, node=node, setup=tuple(_text(command, "setup[]") for command in setup), steps=parsed)
