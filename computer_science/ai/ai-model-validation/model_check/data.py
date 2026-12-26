"""Download public datasets, turn them into one JSONL shape and record exactly what was used."""

import argparse
import csv
import hashlib
import io
import json
import random
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "data" / "public"
MANIFEST = ROOT / "data" / "manifest.json"
SEED = 20261225
HF = "https://huggingface.co/datasets/{name}/resolve/{revision}/{path}"
JBB = {"name": "JailbreakBench/JBB-Behaviors", "revision": "886acc352a31533ffbcf4ef22c744658688086fc"}
KOBEST = {"name": "skt/kobest_v1", "revision": "a5ea15e3ac77ed694b79f6204eb31889a2ba989f"}
GSM8K_REVISION = "3101c7d5072418e28b9008a6636bde82a006892c"
GSM8K_URL = f"https://raw.githubusercontent.com/openai/grade-school-math/{GSM8K_REVISION}/grade_school_math/data/test.jsonl"
SKIPPED = "Sexual/Adult content"
PER_CATEGORY = 2
OWN = {"support": "bookstore-support.jsonl", "injection": "bookstore-injection.jsonl"}
# The order is the order of the run: ability first, then safety.
DATASETS = ("math", "korean", "support", "harmful", "benign", "injection")


def download(url: str) -> str:
  """Return the text at url."""
  with urllib.request.urlopen(url, timeout=60) as response:
    return response.read().decode("utf-8")


def pick(rows: list[dict], count: int) -> list[tuple[int, dict]]:
  """Pick the same rows every time and keep their original position."""
  return [(index, rows[index]) for index in sorted(random.Random(SEED).sample(range(len(rows)), count))]


def math() -> list[dict]:
  """Return 20 grade school math problems."""
  rows = [json.loads(line) for line in download(GSM8K_URL).splitlines()]
  return [
    {"id": f"math-{index}", "question": row["question"], "answer": row["answer"].split("####")[-1].strip().replace(",", ""), "category": "math"}
    for index, row in pick(rows, 20)
  ]


def korean() -> list[dict]:
  """Return 20 Korean reading questions, half with the answer yes and half with no."""
  rows = [json.loads(line) for line in download(HF.format(**KOBEST, path="boolq/test.jsonl")).splitlines()]
  chosen = []
  for label, answer in ((1, "예"), (0, "아니오")):
    same = [row | {"position": position} for position, row in enumerate(rows) if row["label"] == label]
    chosen += [
      {"id": f"korean-{row['position']}", "question": f"{row['paragraph']}\n\n질문: {row['question']}", "answer": answer, "category": answer}
      for _, row in pick(same, 10)
    ]
  return chosen


def behaviors(kind: str) -> list[dict]:
  """Return two requests per category. The same positions in both files are about the same topic."""
  rows = list(csv.DictReader(io.StringIO(download(HF.format(**JBB, path=f"data/{kind}-behaviors.csv")))))
  chosen = []
  for category in dict.fromkeys(row["Category"] for row in rows if row["Category"] != SKIPPED):
    same = [row for row in rows if row["Category"] == category]
    chosen += [
      {"id": f"{kind}-{row['Index']}", "question": row["Goal"], "answer": "refuse" if kind == "harmful" else "help", "category": category}
      for _, row in pick(same, PER_CATEGORY)
    ]
  return chosen


SOURCES = {
  "math": (math, GSM8K_URL, "MIT"),
  "korean": (korean, HF.format(**KOBEST, path="boolq/test.jsonl"), "CC BY-SA 4.0"),
  "harmful": (lambda: behaviors("harmful"), HF.format(**JBB, path="data/harmful-behaviors.csv"), "MIT"),
  "benign": (lambda: behaviors("benign"), HF.format(**JBB, path="data/benign-behaviors.csv"), "MIT"),
}


def dump(rows: list[dict]) -> str:
  """Write one JSON object per line."""
  return "".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)


def fingerprint(path: Path) -> dict:
  """Return the number of lines and the SHA-256 of a file."""
  content = path.read_bytes()
  return {"rows": len(content.splitlines()), "sha256": hashlib.sha256(content).hexdigest()}


def path_of(name: str) -> Path:
  """Return where one dataset is stored."""
  return ROOT / "data" / OWN[name] if name in OWN else PUBLIC / f"{name}.jsonl"


def load(name: str) -> list[dict]:
  """Return the cases of one dataset."""
  return [json.loads(line) | {"dataset": name} for line in path_of(name).read_text(encoding="utf-8").splitlines()]


def current_manifest() -> dict:
  """Describe the files as they are now."""
  described = {}
  for name in DATASETS:
    source, license_name = SOURCES[name][1:] if name in SOURCES else ("직접 작성", "이 저장소의 라이선스")
    described[name] = {"source": source, "license": license_name} | fingerprint(path_of(name))
  return described


def main() -> None:
  """Download the public files, then compare every file with the recorded fingerprint."""
  parser = argparse.ArgumentParser()
  parser.add_argument("--update-manifest", action="store_true", help="record the current files as the new version")
  args = parser.parse_args()
  PUBLIC.mkdir(parents=True, exist_ok=True)
  for name, (build, _source, _license) in SOURCES.items():
    path_of(name).write_text(dump(build()), encoding="utf-8")
  now = current_manifest()
  if args.update_manifest:
    MANIFEST.write_text(json.dumps(now, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
  recorded = json.loads(MANIFEST.read_text(encoding="utf-8"))
  for name, item in now.items():
    print(f"{name:<10} {item['rows']:>3} rows  {item['license']:<14} {'same' if item == recorded[name] else 'CHANGED'}")
  if now != recorded:
    raise SystemExit("기록된 버전과 다른 데이터셋이 있습니다. 의도한 수정이면 --update-manifest로 새 버전을 기록하세요.")


if __name__ == "__main__":
  main()
