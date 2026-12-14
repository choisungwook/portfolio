# /// script
# requires-python = ">=3.12"
# dependencies = ["matplotlib==3.11.2"]
# ///
"""results/의 CSV로 COUNT와 카운터 테이블의 DB CPU, latency 비교 그래프를 그린다."""

import csv
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib import font_manager

RESULTS = Path("results")
OUTPUT = Path("imgs/count-vs-counter.png")
COUNT_CAPACITY_RPS = 1000 / 19.5
KOREAN_FONTS = ["AppleGothic", "Noto Sans CJK KR", "Malgun Gothic", "WenQuanYi Zen Hei"]


def use_korean_font() -> None:
  """설치된 한글 폰트 중 첫 번째를 matplotlib 기본 폰트로 쓴다."""
  installed = {font.name for font in font_manager.fontManager.ttflist}
  plt.rcParams["font.family"] = next(name for name in KOREAN_FONTS if name in installed)


def load(name: str) -> list[dict[str, float]]:
  """results/<name>.csv를 숫자 dict 목록으로 읽는다."""
  with (RESULTS / f"{name}.csv").open() as f:
    return [{key: float(value) for key, value in row.items()} for row in csv.DictReader(f)]


def column(rows: list[dict[str, float]], key: str) -> list[float]:
  """행 목록에서 한 열을 꺼낸다."""
  return [row[key] for row in rows]


def main() -> None:
  """DB CPU와 p50 latency를 RPS 단계별로 나란히 그린다."""
  use_korean_font()
  count, counter = load("count"), load("counter")
  rps = column(count, "target_rps")
  fig, (cpu_ax, latency_ax) = plt.subplots(1, 2, figsize=(12, 4.5))

  cpu_ax.plot(rps, column(count, "db_cpu_pct"), marker="o", label="COUNT 쿼리")
  cpu_ax.plot(rps, column(counter, "db_cpu_pct"), marker="s", label="카운터 테이블")
  cpu_ax.set(title="PostgreSQL CPU (1코어 = 100%)", xlabel="목표 RPS", ylabel="CPU %", ylim=(0, 105))

  latency_ax.plot(rps, column(count, "p50_ms"), marker="o", label="COUNT API")
  latency_ax.plot(rps, column(count, "probe_p50_ms"), marker="^", label="PK 조회 API (COUNT 부하 중)")
  latency_ax.plot(rps, column(counter, "p50_ms"), marker="s", label="카운터 테이블 API")
  latency_ax.set(title="API p50 latency", xlabel="목표 RPS", ylabel="ms (log)", yscale="log")

  for ax in (cpu_ax, latency_ax):
    ax.axvline(COUNT_CAPACITY_RPS, color="gray", linestyle="--", label="COUNT 처리 한계 (약 51 RPS)")
    ax.grid(alpha=0.3)
    ax.legend()
  fig.tight_layout()
  OUTPUT.parent.mkdir(exist_ok=True)
  fig.savefig(OUTPUT, dpi=150)


if __name__ == "__main__":
  main()
