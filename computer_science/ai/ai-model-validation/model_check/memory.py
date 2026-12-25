"""Keep one model in memory at a time so that a small machine does not run out of it."""

import json
import platform
import re
import subprocess
import time
import urllib.request
from pathlib import Path

GIB = 1024**3
# Memory left for the operating system and other apps after the model is loaded.
RESERVE = 2 * GIB
# A loaded model needs more than its file: the context and working buffers come on top.
OVERHEAD = 1.15


def call(url: str, path: str, payload: dict | None = None) -> dict:
  """Send one request to Ollama and return the JSON answer."""
  body = None if payload is None else json.dumps(payload).encode()
  request = urllib.request.Request(url + path, body, {"Content-Type": "application/json"})
  with urllib.request.urlopen(request, timeout=300) as response:
    return json.loads(response.read())


def available() -> int:
  """Return the bytes that can be used without swapping."""
  if platform.system() == "Darwin":
    text = subprocess.run(["vm_stat"], capture_output=True, text=True, check=True).stdout
    total = int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, check=True).stdout)
    size = int(re.search(r"page size of (\d+)", text).group(1))
    # Everything else is free or a copy of a file on disk, which macOS drops when a program needs the space.
    used = re.findall(r"(?:Pages wired down|Anonymous pages|Pages occupied by compressor):\s+(\d+)", text)
    return total - size * sum(map(int, used))
  return int(re.search(r"MemAvailable:\s+(\d+)", Path("/proc/meminfo").read_text()).group(1)) * 1024


def wait_for(need: float, seconds: int = 20) -> int:
  """Give the system time to reclaim the memory of a model that was just unloaded."""
  for _ in range(seconds):
    if available() >= need:
      break
    time.sleep(1)
  return available()


def loaded(url: str) -> dict[str, int]:
  """Return the models that are in memory now and their size."""
  return {item["name"]: item["size"] for item in call(url, "/api/ps").get("models", [])}


def digests(url: str) -> dict[str, str]:
  """Return the fingerprint of every installed model file."""
  return {item["name"]: item["digest"] for item in call(url, "/api/tags")["models"]}


def unload(url: str, model: str) -> None:
  """Take one model out of memory and wait until it is really gone."""
  call(url, "/api/generate", {"model": model, "keep_alive": 0})
  for _ in range(30):
    if model not in loaded(url):
      return
    time.sleep(1)
  raise RuntimeError(f"{model}이 메모리에서 내려가지 않습니다. ollama stop {model}을 실행하세요.")


def prepare(url: str, model: str, mine: list[str]) -> None:
  """Unload the other model of this comparison and stop when the new one does not fit."""
  sizes = {item["name"]: item["size"] for item in call(url, "/api/tags")["models"]}
  if model not in sizes:
    raise SystemExit(f"{model}이 없습니다. ollama pull {model}을 먼저 실행하세요.")
  for name in loaded(url):
    if name == model:
      return
    if name not in mine:
      raise SystemExit(f"비교와 관계없는 {name}이 메모리에 있습니다. 쓰는 중이 아니면 ollama stop {name}을 실행하세요.")
    unload(url, name)
  need = sizes[model] * OVERHEAD + RESERVE
  free = wait_for(need)
  print(f"memory: {free / GIB:.1f} GiB available, {need / GIB:.1f} GiB needed for {model}", flush=True)
  if free < need:
    raise SystemExit("메모리가 부족해 시작하지 않습니다. 다른 앱을 닫거나 더 작은 모델을 고르세요.")
