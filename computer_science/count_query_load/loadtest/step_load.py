# /// script
# requires-python = ">=3.12"
# dependencies = ["httpx==0.29.0"]
# ///
"""RPS를 단계별로 올리며 API latency, 컨테이너 CPU, pg_stat_statements 값을 한 줄씩 기록한다."""

import argparse
import asyncio
import csv
import random
import time
from collections.abc import Callable
from pathlib import Path
from statistics import mean, quantiles

import httpx

API = "http://localhost:18000"
ENDPOINTS = {
  "count": "/boards/{board_id}/posts/count",
  "counter": "/boards/{board_id}/posts/count-from-counter",
}
PROBE_RPS = 5
TOTAL_POSTS = 2_000_000
PG_STAT_SQL = """
SELECT calls, round(mean_exec_time::numeric, 3),
       round((shared_blks_hit + shared_blks_read)::numeric / greatest(calls, 1), 0)
FROM pg_stat_statements
WHERE query LIKE 'SELECT count(*) FROM posts%' OR query LIKE 'SELECT post_count FROM%'
ORDER BY calls DESC LIMIT 1
"""


def parse_args() -> argparse.Namespace:
  """명령행 인자를 읽는다."""
  parser = argparse.ArgumentParser()
  parser.add_argument("--endpoint", choices=ENDPOINTS, default="count")
  parser.add_argument("--steps", default="10,20,40,60,80")
  parser.add_argument("--duration", type=int, default=30, help="단계마다 부하를 거는 초")
  parser.add_argument("--out", type=Path, required=True, help="결과 CSV 경로")
  return parser.parse_args()


async def timed_get(client: httpx.AsyncClient, path: str) -> tuple[float, bool]:
  """GET 한 번의 latency(초)와 성공 여부를 돌려준다. timeout과 연결 오류는 실패로 센다."""
  start = time.perf_counter()
  try:
    response = await client.get(path)
    return time.perf_counter() - start, response.status_code == 200
  except httpx.HTTPError:
    return time.perf_counter() - start, False


async def constant_rate(client: httpx.AsyncClient, make_path: Callable[[], str], rps: int, duration: int) -> list[tuple[float, bool]]:
  """응답을 기다리지 않고 1/rps 초 간격으로 요청을 보낸다(open model). 전부 끝나면 결과를 모은다."""
  tasks = []
  start = time.perf_counter()
  for i in range(rps * duration):
    await asyncio.sleep(max(0.0, start + i / rps - time.perf_counter()))
    tasks.append(asyncio.create_task(timed_get(client, make_path())))
  return await asyncio.gather(*tasks)


async def run(cmd: str) -> str:
  """셸 명령을 실행하고 stdout을 돌려준다."""
  proc = await asyncio.create_subprocess_shell(cmd, stdout=asyncio.subprocess.PIPE)
  stdout, _ = await proc.communicate()
  return stdout.decode().strip()


async def psql(sql: str) -> str:
  """postgres 컨테이너에서 SQL을 실행한다."""
  return await run(f'docker compose exec -T postgres psql -U app -d board -At -F, -c "{sql}"')


async def sample_cpu(samples: dict[str, list[float]], stop: asyncio.Event) -> None:
  """stop이 설정될 때까지 docker stats로 컨테이너별 CPU%를 반복 수집한다."""
  while not stop.is_set():
    output = await run("docker stats --no-stream --format '{{.Name}} {{.CPUPerc}}'")
    for line in output.splitlines():
      name, cpu = line.split()
      for service in ("postgres", "api"):
        if f"-{service}-" in name:
          samples[service].append(float(cpu.rstrip("%")))


def latency_summary(results: list[tuple[float, bool]], duration: int) -> dict:
  """latency 목록을 처리량, 실패 수, p50/p99(ms)로 요약한다."""
  ok = [latency for latency, success in results if success]
  cuts = quantiles(ok, n=100) if len(ok) > 1 else [0.0] * 99
  return {
    "ok_rps": round(len(ok) / duration, 1),
    "errors": len(results) - len(ok),
    "p50_ms": round(cuts[49] * 1000),
    "p99_ms": round(cuts[98] * 1000),
  }


async def call_control_api(method: str, path: str) -> dict:
  """부하용 연결과 섞이지 않도록 새 연결로 /stats 계열 API를 호출한다."""
  async with httpx.AsyncClient(base_url=API, timeout=10.0) as client:
    return (await client.request(method, path)).json()


async def server_side_summary(endpoint: str) -> dict:
  """API의 /stats와 pg_stat_statements에서 이번 단계의 서버 쪽 값을 읽는다."""
  api_stats = await call_control_api("GET", "/stats")
  key = "count" if endpoint == "count" else "count_from_counter"
  calls, mean_ms, buffers_per_call = (await psql(PG_STAT_SQL)).split(",")
  return {
    "db_calls": int(calls),
    "db_mean_ms": float(mean_ms),
    "buffers_per_call": int(buffers_per_call),
    "peak_in_flight": api_stats[key]["peak_in_flight"],
    "pool_wait_p50_ms": api_stats[key]["pool_wait_p50_ms"],
  }


async def run_step(client: httpx.AsyncClient, endpoint: str, rps: int, duration: int) -> dict:
  """대상 API에 rps, PK 조회 API에 PROBE_RPS로 부하를 걸고 측정값을 한 행으로 돌려준다."""
  await call_control_api("POST", "/stats/reset")
  await psql("SELECT pg_stat_statements_reset()")
  samples, stop = {"postgres": [], "api": []}, asyncio.Event()
  sampler = asyncio.create_task(sample_cpu(samples, stop))
  target, probe = await asyncio.gather(
    constant_rate(client, lambda: ENDPOINTS[endpoint].format(board_id=random.randint(1, 4)), rps, duration),
    constant_rate(client, lambda: f"/posts/{random.randint(1, TOTAL_POSTS)}", PROBE_RPS, duration),
  )
  stop.set()
  await sampler
  return {
    "target_rps": rps,
    **latency_summary(target, duration),
    "probe_p50_ms": latency_summary(probe, duration)["p50_ms"],
    "db_cpu_pct": round(mean(samples["postgres"])),
    "api_cpu_pct": round(mean(samples["api"])),
    **await server_side_summary(endpoint),
  }


async def main() -> None:
  """단계마다 측정한 행을 출력하고 CSV에 쓴다."""
  args = parse_args()
  args.out.parent.mkdir(parents=True, exist_ok=True)
  limits = httpx.Limits(max_connections=2000, max_keepalive_connections=200)
  async with httpx.AsyncClient(base_url=API, timeout=10.0, limits=limits) as client:
    rows = []
    for rps in map(int, args.steps.split(",")):
      rows.append(await run_step(client, args.endpoint, rps, args.duration))
      print(rows[-1], flush=True)
      await asyncio.sleep(5)
  with args.out.open("w", newline="") as f:
    writer = csv.DictWriter(f, fieldnames=rows[0].keys())
    writer.writeheader()
    writer.writerows(rows)


if __name__ == "__main__":
  asyncio.run(main())
