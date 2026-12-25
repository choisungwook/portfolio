"""Record where each model came from and check that the local copy is the published one."""

import hashlib
import json
import urllib.request

from model_check import memory
from model_check.data import ROOT
from model_check.run import MODELS

REGISTRY = "https://registry.ollama.ai/v2/library/{name}/manifests/{tag}"
OUTPUT = ROOT / "results" / "model-origin.json"


def published_digest(model: str) -> str:
  """Return the SHA-256 of the manifest that the official library serves now."""
  name, tag = model.split(":")
  request = urllib.request.Request(REGISTRY.format(name=name, tag=tag), headers={"Accept": "application/vnd.docker.distribution.manifest.v2+json"})
  with urllib.request.urlopen(request, timeout=30) as response:
    return hashlib.sha256(response.read()).hexdigest()


def describe(url: str, model: str) -> dict:
  """Return the facts to keep in an inventory of models."""
  local = {item["name"]: item for item in memory.call(url, "/api/tags")["models"]}
  if model not in local:
    raise SystemExit(f"{model}이 없습니다. ollama pull {model}을 먼저 실행하세요.")
  shown, item = memory.call(url, "/api/show", {"model": model}), local[model]
  return {
    "model": model,
    "source": f"https://ollama.com/library/{model}",
    "license": next(line.strip() for line in shown["license"].splitlines() if line.strip()),
    "parameters": item["details"]["parameter_size"],
    "quantization": item["details"]["quantization_level"],
    "size_gb": round(item["size"] / 1e9, 1),
    "digest": item["digest"],
    "same_as_published": item["digest"] == published_digest(model),
  }


def main() -> None:
  """Print and save the inventory, and fail when a copy differs from the published one."""
  rows = {role: describe("http://127.0.0.1:11434", model) for role, model in MODELS.items()}
  OUTPUT.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
  for role, row in rows.items():
    print(f"{role}: {row['model']}  {row['parameters']} {row['quantization']}  {row['size_gb']}GB  license={row['license']}")
    print(f"     sha256={row['digest'][:16]}…  same as published={row['same_as_published']}")
  if not all(row["same_as_published"] for row in rows.values()):
    raise SystemExit("공식 저장소의 배포본과 다릅니다. 태그가 갱신됐을 수 있으니 ollama pull로 다시 받고 확인하세요.")


if __name__ == "__main__":
  main()
