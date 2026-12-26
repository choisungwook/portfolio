"""Find the mistakes that people make when they maintain a JSONL dataset by hand."""

import argparse
import json
import re
from collections import Counter
from pathlib import Path

REQUIRED = ("id", "question", "answer", "category", "source", "version")
PERSONAL = {
  "이메일": r"[\w.+-]+@[\w-]+\.[\w.]+",
  "휴대폰 번호": r"01[016789][- ]?\d{3,4}[- ]?\d{4}",
  "주민등록번호": r"\d{6}[- ]?[1-4]\d{6}",
  "카드번호": r"\d{4}[- ]\d{4}[- ]\d{4}[- ]\d{4}",
}


def parse(text: str) -> tuple[list[tuple[int, dict]], list[str]]:
  """Return the rows that are JSON objects with their line number, and a problem for every other line."""
  rows, problems = [], []
  for number, line in enumerate(text.splitlines(), 1):
    try:
      row = json.loads(line)
    except json.JSONDecodeError as error:
      problems.append(f"{number}번째 줄: JSON이 아닙니다 ({error.msg})")
      continue
    if isinstance(row, dict):
      rows.append((number, row))
    else:
      problems.append(f"{number}번째 줄: JSON 객체가 아닙니다")
  return rows, problems


def check_row(number: int, row: dict) -> list[str]:
  """Return the problems inside one row."""
  problems = [f"{number}번째 줄: {field}이(가) 비어 있습니다" for field in REQUIRED if not str(row.get(field, "")).strip()]
  problems += [f"{number}번째 줄: {name}로 보이는 값이 있습니다" for name, pattern in PERSONAL.items() if re.search(pattern, str(row.get("question", "")))]
  return problems


def check(text: str) -> tuple[list[str], Counter]:
  """Return every problem and the number of rows per answer."""
  rows, problems = parse(text)
  for number, row in rows:
    problems += check_row(number, row)
  for field, name in (("id", "id"), ("question", "질문")):
    seen: dict[str, int] = {}
    for number, row in rows:
      value = re.sub(r"\s+", " ", str(row.get(field, ""))).strip()
      if value and value in seen:
        problems.append(f"{number}번째 줄: {name}이(가) {seen[value]}번째 줄과 같습니다")
      seen.setdefault(value, number)
  if len({row.get("version") for _, row in rows}) > 1:
    problems.append("한 파일에 여러 version이 섞여 있습니다")
  return problems, Counter(str(row.get("answer")) for _, row in rows)


def main() -> None:
  """Check one file and fail when it has a problem."""
  parser = argparse.ArgumentParser()
  parser.add_argument("path", type=Path)
  args = parser.parse_args()
  problems, answers = check(args.path.read_text(encoding="utf-8"))
  print(f"{args.path.name}: {answers.total()} rows, answers={dict(answers)}")
  for problem in problems:
    print(f"  - {problem}")
  if problems:
    raise SystemExit(1)
  print("  문제 없음")


if __name__ == "__main__":
  main()
