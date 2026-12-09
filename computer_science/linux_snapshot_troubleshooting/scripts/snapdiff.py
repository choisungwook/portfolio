# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""N초 간격으로 /proc 스냅샷을 찍고 두 스냅샷의 차이로 프로세스별 disk IO, page fault, swap과 시스템 TCP 카운터를 출력한다."""

import argparse
import os
import time
from dataclasses import dataclass
from pathlib import Path

PROC = Path("/proc")
TCP_KEYS = {
  "Tcp": ["RetransSegs", "OutRsts", "EstabResets", "AttemptFails"],
  "TcpExt": ["TCPAbortOnClose", "TCPAbortOnData", "TCPTimeouts"],
}


@dataclass
class ProcSample:
  """PID 하나의 누적 카운터와 swap 게이지."""

  comm: str
  read_bytes: int
  write_bytes: int
  minflt: int
  majflt: int
  swap_kb: int


def read_kv(path: Path, sep: str = ":") -> dict[str, str]:
  """`key: value` 형식 파일을 dict로 읽는다. 입력: 파일 경로, 출력: {key: value}."""
  result = {}
  for line in path.read_text().splitlines():
    key, _, value = line.partition(sep)
    result[key.strip()] = value.strip()
  return result


def read_proc(pid: str) -> ProcSample | None:
  """PID 하나의 누적 카운터를 읽는다. 입력: PID, 출력: ProcSample 또는 사라진 프로세스면 None."""
  base = PROC / pid
  try:
    stat = (base / "stat").read_text()
    io = read_kv(base / "io")
    status = read_kv(base / "status")
  except (FileNotFoundError, ProcessLookupError, PermissionError):
    return None
  comm = stat[stat.index("(") + 1 : stat.rindex(")")]
  fields = stat[stat.rindex(")") + 2 :].split()
  return ProcSample(
    comm=comm,
    read_bytes=int(io["read_bytes"]),
    write_bytes=int(io["write_bytes"]),
    minflt=int(fields[7]),
    majflt=int(fields[9]),
    swap_kb=int(status.get("VmSwap", "0 kB").split()[0]),
  )


def snapshot_procs() -> dict[str, ProcSample]:
  """모든 PID의 카운터를 읽는다. 출력: {pid: ProcSample}."""
  samples = {}
  for entry in os.listdir(PROC):
    if entry.isdigit() and (sample := read_proc(entry)):
      samples[entry] = sample
  return samples


def snapshot_tcp() -> dict[str, int]:
  """/proc/net/snmp, /proc/net/netstat에서 TCP 카운터를 읽는다. 출력: {"Tcp.RetransSegs": 값, ...}."""
  counters = {}
  for name in ("snmp", "netstat"):
    lines = (PROC / "net" / name).read_text().splitlines()
    for header, values in zip(lines[::2], lines[1::2]):
      prefix, *keys = header.split()
      prefix = prefix.rstrip(":")
      for key, value in zip(keys, values.split()[1:]):
        if key in TCP_KEYS.get(prefix, []):
          counters[f"{prefix}.{key}"] = int(value)
  return counters


def diff_procs(before: dict[str, ProcSample], after: dict[str, ProcSample]) -> list[tuple]:
  """두 스냅샷에 모두 있는 PID의 증가량을 계산한다. 출력: (pid, comm, read, write, minflt, majflt, swap 변화, swap) 목록."""
  rows = []
  for pid, new in after.items():
    old = before.get(pid)
    if old is None:
      continue
    rows.append(
      (
        pid,
        new.comm,
        new.read_bytes - old.read_bytes,
        new.write_bytes - old.write_bytes,
        new.minflt - old.minflt,
        new.majflt - old.majflt,
        new.swap_kb - old.swap_kb,
        new.swap_kb,
      )
    )
  return rows


def print_procs(rows: list[tuple], interval: float, top: int) -> None:
  """증가량이 큰 순으로 상위 프로세스를 초당 값으로 출력한다."""
  rows.sort(key=lambda r: (r[2] + r[3], r[5], r[4]), reverse=True)
  print(f"{'PID':>7} {'COMM':<15} {'rKB/s':>9} {'wKB/s':>9} {'minflt/s':>9} {'majflt/s':>9} {'dSwapKB':>8} {'SwapKB':>8}")
  for pid, comm, rd, wr, minf, majf, dswap, swap in rows[:top]:
    print(
      f"{pid:>7} {comm[:15]:<15} {rd / 1024 / interval:>9.1f} {wr / 1024 / interval:>9.1f} {minf / interval:>9.1f} {majf / interval:>9.1f} {dswap:>8} {swap:>8}"
    )


def print_tcp(before: dict[str, int], after: dict[str, int]) -> None:
  """TCP 카운터의 증가량을 출력한다."""
  print("  ".join(f"{key}=+{after[key] - before.get(key, 0)}" for key in sorted(after)))


def main() -> None:
  """인자를 읽고 interval마다 스냅샷 diff를 출력한다."""
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("-i", "--interval", type=float, default=5, help="스냅샷 간격(초)")
  parser.add_argument("-c", "--count", type=int, default=0, help="비교 횟수, 0이면 무한")
  parser.add_argument("-n", "--top", type=int, default=5, help="출력할 상위 프로세스 수")
  args = parser.parse_args()

  procs, tcp = snapshot_procs(), snapshot_tcp()
  done = 0
  while args.count == 0 or done < args.count:
    time.sleep(args.interval)
    new_procs, new_tcp = snapshot_procs(), snapshot_tcp()
    print(f"--- {time.strftime('%H:%M:%S')} (interval {args.interval:g}s)")
    print_procs(diff_procs(procs, new_procs), args.interval, args.top)
    print_tcp(tcp, new_tcp)
    procs, tcp = new_procs, new_tcp
    done += 1


if __name__ == "__main__":
  main()
