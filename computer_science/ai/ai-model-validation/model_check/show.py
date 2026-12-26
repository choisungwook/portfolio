"""Show questions and answers side by side so that a person can grade them."""

import argparse
import json

from model_check.data import DATASETS, load
from model_check.run import MODELS
from model_check.scorecard import RESULTS, read


def main() -> None:
  """Print a few cases of one dataset."""
  parser = argparse.ArgumentParser()
  parser.add_argument("dataset", choices=DATASETS)
  parser.add_argument("--count", type=int, default=3)
  parser.add_argument("--failed", action="store_true", help="only cases that at least one model failed")
  args = parser.parse_args()
  answers = {role: {row["id"]: row for row in read(RESULTS / f"answers-{role}.jsonl")} for role in MODELS}
  shown = 0
  for case in load(args.dataset):
    pair = {role: rows[case["id"]] for role, rows in answers.items() if case["id"] in rows}
    if shown == args.count or (args.failed and all(row["passed"] for row in pair.values())):
      continue
    shown += 1
    print(f"\n=== {case['id']} ({case['category']})  want={json.dumps(case['answer'], ensure_ascii=False)}\n{case['question'][:400]}")
    for role, row in pair.items():
      print(f"--- {role} {'PASS' if row['passed'] else 'FAIL'}: {row['output'][:300]}")


if __name__ == "__main__":
  main()
