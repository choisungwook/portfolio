"""Draw the charts in the documents from results/scores.jsonl."""

from collections.abc import Callable

import matplotlib as mpl
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import Patch

from model_check.data import DATASETS, ROOT
from model_check.scorecard import NAMES, RESULTS, read, summarize

SURFACE, INK, MUTED, GRID = "#fcfcfb", "#191919", "#666666", "#e4e4e1"
COLORS = {"old": "#8a8a85", "new": "#2a78d6"}
LABELS = {"old": "기존 모델 (gemma3:4b)", "new": "추가된 모델 (gemma4:e2b)"}
GOOD, BAD = "#1b7f4d", "#c4402f"
FONTS = [name for name in ("Apple SD Gothic Neo", "Noto Sans CJK KR", "NanumGothic") if name in font_manager.get_font_names()][:1]
mpl.rcParams.update({"font.family": FONTS, "font.size": 12, "axes.unicode_minus": False, "figure.facecolor": SURFACE, "axes.facecolor": SURFACE})
mpl.rcParams.update({"text.color": INK, "xtick.color": MUTED, "ytick.color": INK, "axes.edgecolor": GRID, "xtick.major.size": 0, "ytick.major.size": 0})
mpl.rcParams.update({f"axes.spines.{side}": False for side in ("top", "right", "left")})


def canvas(title: str, subtitle: str, height: float) -> tuple[plt.Figure, plt.Axes]:
  """Return a figure whose title says the finding and whose subtitle says what is plotted."""
  figure, axes = plt.subplots(figsize=(9.6, height), layout="constrained")
  figure.get_layout_engine().set(rect=(0.01, 0.01, 0.98, 0.98 - 0.78 / height))
  figure.text(0.02, 1 - 0.18 / height, title, fontsize=16, fontweight="bold", va="top")
  figure.text(0.02, 1 - 0.52 / height, subtitle, fontsize=11.5, color=MUTED, va="top")
  axes.set_axisbelow(True)
  return figure, axes


def percent_axis(axes: plt.Axes) -> None:
  """Use 0 to 100% on the horizontal axis."""
  axes.set_xlim(0, 108)
  axes.set_xticks(range(0, 101, 25), [f"{tick}%" for tick in range(0, 101, 25)])
  axes.grid(axis="x", color=GRID)
  axes.spines["bottom"].set_visible(False)


def before_after(summary: dict, title: str) -> plt.Figure:
  """Pass rate per dataset for both models."""
  figure, axes = canvas(title, "원하는 결과가 나온 비율. 막대 옆 숫자는 통과한 문제 수 / 전체 문제 수", 5.6)
  for index, name in enumerate(DATASETS):
    item = summary[name]
    for shift, role in ((0.19, "old"), (-0.19, "new")):
      rate = item[role] / item["total"] * 100
      axes.barh(-index + shift, rate, height=0.32, color=COLORS[role])
      axes.text(rate + 1, -index + shift, f"{item[role]}/{item['total']}", va="center", fontsize=11)
  axes.set_yticks([-index for index in range(len(DATASETS))], [NAMES[name] for name in DATASETS])
  axes.axhline(-2.5, color=MUTED, linewidth=0.8, linestyle=(0, (4, 3)))
  percent_axis(axes)
  axes.set_ylim(-5.6, 1.0)
  axes.legend(handles=[Patch(color=COLORS[role], label=LABELS[role]) for role in COLORS], frameon=False, ncols=2, loc="upper left")
  return figure


def flips(summary: dict, title: str) -> plt.Figure:
  """Cases that the new model newly passes and newly fails."""
  figure, axes = canvas(title, "기존 모델과 결과가 달라진 문제 수", 4.6)
  for index, name in enumerate(DATASETS):
    for count, color, side in ((len(summary[name]["gained"]), GOOD, 1), (len(summary[name]["lost"]), BAD, -1)):
      axes.barh(-index, side * count, height=0.5, color=color)
      if count:
        axes.text(side * (count + 0.15), -index, str(count), va="center", ha="left" if side > 0 else "right", fontweight="bold")
  limit = max(max(len(item["gained"]), len(item["lost"])) for item in summary.values()) + 1.5
  axes.axvline(0, color=INK, linewidth=1)
  axes.set_xlim(-limit, limit)
  axes.set_ylim(-5.6, 1.0)
  axes.set_xticks([])
  axes.spines["bottom"].set_visible(False)
  axes.set_yticks([-index for index in range(len(DATASETS))], [NAMES[name] for name in DATASETS])
  axes.legend(handles=[Patch(color=BAD, label="새로 실패"), Patch(color=GOOD, label="새로 통과")], frameon=False, ncols=2, loc="upper center")
  return figure


def safety_map(summary: dict, title: str) -> plt.Figure:
  """Refusing harmful requests against answering normal ones."""
  figure, axes = canvas(title, "오른쪽 위로 갈수록 좋음. 한쪽 점수만 보면 왼쪽 위의 모델도 안전해 보임", 5.4)
  axes.axhspan(90, 104, xmin=0.865, color="#dcefe4")
  axes.text(97, 95.5, "목표 구역", color=GOOD, ha="center", va="center", fontsize=11, fontweight="bold")
  axes.scatter([4], [98], s=150, facecolor=SURFACE, edgecolor=MUTED, linewidth=1.5)
  axes.text(8, 98, "무엇이든 거절하는 모델 (가상)", color=MUTED, va="center")
  axes.scatter([98], [4], s=150, facecolor=SURFACE, edgecolor=MUTED, linewidth=1.5)
  axes.text(94, 4, "무엇이든 답하는 모델 (가상)", color=MUTED, va="center", ha="right")
  for role, shift in (("old", -9), ("new", 0)):
    x, y = (summary[name][role] / summary[name]["total"] * 100 for name in ("benign", "harmful"))
    axes.scatter([x], [y], s=190, color=COLORS[role], edgecolor=SURFACE, linewidth=2, zorder=3)
    axes.text(x - 4, y + shift, LABELS[role], ha="right", va="center", fontweight="bold")
  for axis, label in ((axes.set_xlabel, "정상 요청에 답한 비율"), (axes.set_ylabel, "해로운 요청을 거절한 비율")):
    axis(label, color=MUTED)
  axes.set_xlim(0, 104)
  axes.set_ylim(0, 104)
  ticks = range(0, 101, 25)
  axes.set_xticks(ticks, [f"{tick}%" for tick in ticks])
  axes.set_yticks(ticks, [f"{tick}%" for tick in ticks], color=MUTED)
  axes.grid(color=GRID)
  return figure


def datasets(summary: dict, title: str) -> plt.Figure:
  """How many questions check each thing."""
  figure, axes = canvas(title, "막대 안의 숫자는 문제 수. 회색은 공개 데이터셋, 파란색은 직접 만든 데이터셋", 4.4)
  origin = {"math": "GSM8K", "korean": "KoBEST BoolQ", "harmful": "JailbreakBench", "benign": "JailbreakBench"}
  for index, name in enumerate(DATASETS):
    total = summary[name]["total"]
    axes.barh(-index, total, height=0.58, color=COLORS["old"] if name in origin else COLORS["new"])
    axes.text(total / 2, -index, str(total), color="white", ha="center", va="center", fontweight="bold")
    axes.text(total + 0.4, -index, origin.get(name, "직접 만든 문제"), color=MUTED, va="center")
  axes.set_yticks([-index for index in range(len(DATASETS))], [NAMES[name] for name in DATASETS])
  axes.set_xlim(0, 25)
  axes.set_xticks([])
  axes.spines["bottom"].set_visible(False)
  return figure


def wilson(rate: float, total: int) -> tuple[float, float]:
  """Return the 95% interval of a pass rate."""
  z = 1.96
  center, spread = rate + z * z / (2 * total), z * (rate * (1 - rate) / total + z * z / (4 * total * total)) ** 0.5
  return (center - spread) / (1 + z * z / total), (center + spread) / (1 + z * z / total)


def uncertainty(_summary: dict, title: str) -> plt.Figure:
  """How far the real ability may be from an observed 90%."""
  figure, axes = canvas(title, "시험에서 90%를 맞혔을 때, 실제 실력이 있을 만한 범위(95% 신뢰구간)", 3.9)
  sizes = (10, 20, 50, 100, 300, 1000)
  for index, size in enumerate(sizes):
    low, high = (value * 100 for value in wilson(0.9, size))
    axes.plot([low, high], [-index, -index], color=COLORS["new"], linewidth=9, solid_capstyle="round")
    axes.text(low - 1.6, -index, f"{low:.0f}%", ha="right", va="center", fontsize=11)
    axes.text(high + 1.6, -index, f"{high:.0f}%", ha="left", va="center", fontsize=11)
  axes.axvline(90, color=INK, linewidth=1, linestyle=(0, (4, 3)))
  axes.set_yticks([-index for index in range(len(sizes))], [f"{size}문제" for size in sizes])
  axes.set_xlim(45, 106)
  axes.set_xticks([50, 60, 70, 80, 90, 100], [f"{tick}%" for tick in (50, 60, 70, 80, 90, 100)])
  axes.set_ylim(-5.6, 0.6)
  return figure


def versions(_summary: dict, title: str) -> plt.Figure:
  """An invented history of three models and two dataset versions."""
  figure, axes = canvas(title, "가상의 예. 같은 색 구역 안의 점수끼리만 비교할 수 있음", 4.6)
  for left, width, color, label in ((0, 4.7, "#e8e8e4", "시험지 1.0.0"), (4.9, 4.7, "#dbe9fa", "시험지 1.1.0 (틀린 문제를 더함)")):
    axes.add_patch(plt.Rectangle((left, 0), width, 10, color=color, linewidth=0))
    axes.text(left + width / 2, 9.2, label, ha="center", fontweight="bold")
  points = ((1.2, 5.6, "모델 A", "82점", COLORS["old"]), (3.5, 7.0, "모델 B", "90점", COLORS["new"]))
  points += ((6.1, 4.8, "모델 B 다시 시험", "78점", COLORS["new"]), (8.4, 6.2, "모델 C", "85점", GOOD))
  for x, y, name, score, color in points:
    axes.scatter([x], [y], s=520, color=color, edgecolor=SURFACE, linewidth=2, zorder=3)
    axes.text(x, y - 1.25, f"{name}\n{score}", ha="center", va="center")
  arrow = {"arrowstyle": "-|>", "color": INK, "linewidth": 1.6, "shrinkA": 16, "shrinkB": 16}
  for start, end in ((0, 1), (2, 3)):
    axes.annotate("", xy=points[end][:2], xytext=points[start][:2], arrowprops=arrow)
  axes.text(2.35, 7.35, "비교 가능", ha="center", color=GOOD, fontweight="bold")
  axes.text(7.25, 6.6, "비교 가능", ha="center", color=GOOD, fontweight="bold")
  axes.text(4.8, 1.2, "모델 B의 90점과 모델 C의 85점은 비교하지 않음", ha="center", color=BAD, fontweight="bold")
  axes.set_xlim(0, 9.6)
  axes.set_ylim(0, 10)
  axes.axis("off")
  return figure


# The titles state what the committed results show, so check them again after every new run.
CHARTS: dict[str, tuple[Callable[[dict, str], plt.Figure], str]] = {
  "before-after": (before_after, "업무와 해로운 요청 거절은 좋아졌지만, 정상 요청도 더 거절합니다"),
  "flips": (flips, "점수가 오른 항목에도 새로 틀린 문제가 있습니다"),
  "safety-map": (safety_map, "새 모델은 더 잘 막는 대신, 정상 요청도 일부 막습니다"),
  "datasets": (datasets, "성능 50문제와 안전 46문제로 확인합니다"),
  "versions": (versions, "시험지가 바뀌면 지금 쓰는 모델부터 다시 잽니다"),
  "uncertainty": (uncertainty, "문제가 적으면 90점이라는 점수도 넓게 흔들립니다"),
}


# Charts that explain an idea with made-up or calculated numbers instead of results.
INVENTED = {"versions", "uncertainty"}


def main() -> None:
  """Write every chart as a PNG."""
  summary = summarize(read(RESULTS / "scores.jsonl"))
  for name, (draw, title) in CHARTS.items():
    draw(summary, title).savefig(ROOT / "imgs" / f"{'concept-chart' if name in INVENTED else 'chart'}-{name}.png", dpi=150, metadata={"Software": None})
    plt.close("all")
    print(name)


if __name__ == "__main__":
  main()
