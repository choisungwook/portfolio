# /// script
# requires-python = ">=3.11"
# dependencies = ["matplotlib==3.10.8"]
# ///
"""Plot application outcomes and Aurora status using anonymous lab JSONL logs."""

import argparse
import datetime as dt
import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.lines import Line2D

COLORS = {"source": "#2d6caf", "target": "#087f69", "failure": "#bc4436"}
LANES = [("reuse", "Reuse DB connection"), ("fresh", "Connect per request")]


def read_jsonl(path: Path) -> list[dict]:
  """Load JSONL records in timestamp order."""
  records = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
  return sorted(records, key=lambda record: record["at"])


def seconds(record: dict, start: dt.datetime) -> float:
  """Return a record's timestamp relative to the modify request."""
  return (dt.datetime.fromisoformat(record["at"].replace("Z", "+00:00")) - start).total_seconds()


def plot(app_log: Path, rds_log: Path, output: Path) -> None:
  """Render two application lanes and the control plane polling window."""
  requests = [record for record in read_jsonl(app_log) if "lane" in record]
  rds = read_jsonl(rds_log)
  start = dt.datetime.fromisoformat(next(record["at"] for record in rds if record["event"] == "move_requested").replace("Z", "+00:00"))
  completed = seconds(next(record for record in rds if record["event"] == "move_complete"), start)

  figure, axis = plt.subplots(figsize=(10, 3.4), layout="constrained")
  axis.axvspan(0, completed, color="#e5e8ee", zorder=0)
  axis.axvline(0, color="#525a69", linewidth=1)
  axis.axvline(completed, color="#525a69", linewidth=1)
  axis.text(0, 2.43, "Modify requested", ha="left", fontsize=9)
  axis.text(completed, 2.43, "Target available", ha="right", fontsize=9)
  for lane_index, (lane, _) in enumerate(LANES):
    for record in (item for item in requests if item["lane"] == lane):
      category = record["server_vpc"] if record["result"] == "ok" else "failure"
      x = seconds(record, start)
      y = 2 - lane_index - (0.06 if category == "failure" else 0)
      axis.scatter(x, y, s=15, color=COLORS.get(category, "#667085"), marker="x" if category == "failure" else ".")
  axis.set_yticks([2, 1], [label for _, label in LANES])
  axis.set_ylim(0.6, 2.68)
  times = [seconds(record, start) for record in requests]
  axis.set_xlim(min(-13, min(times) - 2), max(completed + 12, max(times) + 2))
  axis.set_xlabel("Seconds since ModifyDBCluster request")
  axis.set_title("Application requests during the Aurora VPC move", loc="left", pad=12, weight="bold")
  axis.grid(axis="x", color="#edf0f4", zorder=0)
  axis.spines[["top", "right", "left"]].set_visible(False)
  legend = [
    Line2D([], [], color=COLORS["source"], marker=".", linestyle="", label="SQL success in source"),
    Line2D([], [], color=COLORS["target"], marker=".", linestyle="", label="SQL success in target"),
    Line2D([], [], color=COLORS["failure"], marker="x", linestyle="", label="Failed request"),
  ]
  axis.legend(handles=legend, loc="lower center", ncol=3, frameon=False)
  figure.savefig(output, dpi=170)


def main() -> None:
  """Read input paths and write a PNG."""
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("application", type=Path)
  parser.add_argument("rds", type=Path)
  parser.add_argument("output", type=Path)
  arguments = parser.parse_args()
  plot(arguments.application, arguments.rds, arguments.output)


if __name__ == "__main__":
  main()
