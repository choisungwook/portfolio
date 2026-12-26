"""Add one question to a dataset we own, raise its version and write down why."""

import argparse
import datetime
import json
from pathlib import Path

from model_check.data import DATASETS, MANIFEST, OWN, ROOT, current_manifest, dump, path_of
from model_check.lint_data import check

HISTORY = ROOT / "data" / "HISTORY.md"


def raise_version(version: str) -> str:
  """Return the next minor version. A new question changes the score, so it is never the same version."""
  major, minor, _patch = version.split(".")
  return f"{major}.{int(minor) + 1}.0"


def add(rows: list[dict], question: str, answer: str, category: str, source: str) -> list[dict]:
  """Return the rows with the new question at the end and one common new version."""
  prefix, number = rows[-1]["id"].rsplit("-", 1)
  version = raise_version(rows[-1]["version"])
  new = {"id": f"{prefix}-{int(number) + 1:02}", "question": question, "answer": answer, "category": category, "source": source}
  return [row | {"version": version} for row in [*rows, new]]


def save(path: Path, rows: list[dict], reason: str) -> None:
  """Write the dataset, its fingerprint and one line of history."""
  path.write_text(dump(rows), encoding="utf-8")
  MANIFEST.write_text(json.dumps(current_manifest(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
  today = datetime.datetime.now(tz=datetime.UTC).astimezone().date().isoformat()
  with HISTORY.open("a", encoding="utf-8") as file:
    file.write(f"| {today} | `{path.name}` | {rows[-1]['version']} | {rows[-1]['id']} | {reason} |\n")


def main() -> None:
  """Add one question after the same checks that the whole file must pass."""
  parser = argparse.ArgumentParser()
  parser.add_argument("dataset", choices=OWN)
  parser.add_argument("--question", required=True)
  parser.add_argument("--answer", required=True)
  parser.add_argument("--category", required=True)
  parser.add_argument("--source", required=True, help="where the question came from")
  parser.add_argument("--reason", required=True, help="why the dataset needs it")
  args = parser.parse_args()
  if not all(path_of(name).exists() for name in DATASETS):
    raise SystemExit("먼저 python -m model_check.data로 공개 데이터셋을 내려받으세요.")
  path = path_of(args.dataset)
  rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
  known = {row["answer"] for row in rows}
  if args.answer not in known:
    raise SystemExit(f"정답은 {', '.join(sorted(known))} 중 하나여야 합니다.")
  updated = add(rows, args.question, args.answer, args.category, args.source)
  problems, _ = check(dump(updated))
  if problems:
    raise SystemExit("추가하지 않았습니다.\n" + "\n".join(f"  - {problem}" for problem in problems))
  save(path, updated, args.reason)
  print(f"{path.name}: {rows[-1]['version']} → {updated[-1]['version']}, {updated[-1]['id']} 추가, 모두 {len(updated)}문제")


if __name__ == "__main__":
  main()
