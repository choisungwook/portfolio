# /// script
# requires-python = ">=3.12"
# dependencies = ["matplotlib==3.10.*"]
# ///
"""results/의 실측값으로 docs에 넣는 차트를 그린다. 실행: uv run scripts/plot.py"""

import json
from pathlib import Path

import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
BLUE, ORANGE, GRAY, GREEN = "#2a6fdb", "#e07b39", "#9aa3ad", "#2f9e6e"
plt.rcParams.update({"font.family": ["Apple SD Gothic Neo"], "axes.spines.top": False, "axes.spines.right": False, "font.size": 11})


def load(name: str, run: str) -> list[dict]:
  """결과 파일에서 실행 하나의 턴 목록을 읽는다."""
  return [r for r in json.loads((ROOT / "results" / f"{name}.json").read_text()) if r["run"] == run]


def prefix_chart() -> None:
  """history를 다루는 방식과 라우팅이 prompt 계산 시간에 주는 영향을 그린다."""
  figure, (left, right) = plt.subplots(1, 2, figsize=(12, 4.6), sharey=True)
  for run, label, color in (
    ("append-only", "뒤에만 추가", BLUE),
    ("sliding-window", "최근 5개 메시지만 유지", GREEN),
    ("timestamp-first", "맨 앞에 현재 시각", ORANGE),
  ):
    left.plot(range(1, 9), [r["provider"]["prompt_eval_ms"] for r in load("prefix", run)], marker="o", color=color, label=label)
  left.set(title="history를 다루는 방식 (배포 1개)", xlabel="턴", ylabel="prompt 계산 시간 (ms)")
  for name, label, color in (("loadbalance-shuffle", "기본 라우팅", ORANGE), ("loadbalance-affinity", "session affinity", BLUE)):
    rows = load(name, "load-balanced")
    values = [r["provider"]["prompt_eval_ms"] for r in rows]
    right.plot(range(1, 9), values, marker="o", color=color, label=label)
    if name.endswith("shuffle"):
      for row, value in zip(rows, values, strict=True):
        right.annotate(row["provider"]["upstream"], (row["turn"], value), textcoords="offset points", xytext=(0, 8), ha="center", color=color)
  right.set(title="라우팅 (배포 a와 b, 점 위 글자가 받은 배포)", xlabel="턴")
  for axis in (left, right):
    axis.legend(frameon=False, loc="center right")
    axis.set_ylim(0, 6800)
  save(figure, "prefix-cache.png")


def bedrock_chart() -> None:
  """Bedrock에 들어간 token의 종류와 턴별 비용을 그린다."""
  plain, cached = load("bedrock", "sonnet"), load("bedrock", "sonnet-cached")
  figure, (left, right) = plt.subplots(1, 2, figsize=(12, 4.6))
  read = [r["usage"]["cache_read_input_tokens"] for r in cached]
  write = [r["usage"]["cache_creation_input_tokens"] for r in cached]
  left.bar(range(1, 9), read, color=BLUE, label="cache read (0.1배)")
  left.bar(range(1, 9), write, bottom=read, color=ORANGE, label="cache write (1.25배)")
  left.set(title="cachePoint를 넣은 세션의 입력 token", xlabel="턴", ylabel="token")
  left.set_ylim(0, 2900)
  left.legend(frameon=False, loc="upper left", ncols=2)
  for rows, label, color in ((plain, "cachePoint 없음", GRAY), (cached, "cachePoint 있음", BLUE)):
    costs = [float(r["cost_usd"]) * 1000 for r in rows]
    right.plot(range(1, 9), costs, marker="o", color=color, label=f"{label} (합계 ${sum(costs) / 1000:.4f})")
  right.set(title="턴별 비용", xlabel="턴", ylabel="0.001 USD")
  right.set_ylim(0, 11)
  right.legend(frameon=False, loc="upper left")
  save(figure, "bedrock-prompt-cache.png")


def save(figure: plt.Figure, name: str) -> None:
  """imgs/에 저장한다."""
  figure.tight_layout()
  figure.savefig(ROOT / "imgs" / name, dpi=130)


if __name__ == "__main__":
  prefix_chart()
  bedrock_chart()
