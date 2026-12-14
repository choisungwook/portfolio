"""API 프로세스 안에서 요청별 pool 대기 시간과 쿼리 시간을 모은다."""

import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from statistics import quantiles


def percentile_ms(values: list[float], pct: int) -> float:
  """초 단위 값 목록에서 pct 백분위를 ms로 돌려준다. 값이 2개 미만이면 최댓값이나 0을 쓴다."""
  if len(values) < 2:
    return round(max(values, default=0.0) * 1000, 1)
  return round(quantiles(values, n=100)[pct - 1] * 1000, 1)


@dataclass
class RequestStats:
  """요청 수, 동시 처리 중인 요청 수, pool 대기·쿼리 시간을 기록한다."""

  requests: int = 0
  in_flight: int = 0
  peak_in_flight: int = 0
  pool_waits: list[float] = field(default_factory=list)
  query_times: list[float] = field(default_factory=list)

  def reset(self) -> None:
    """측정 구간을 새로 시작한다. 처리 중인 요청 수는 유지한다."""
    self.requests = 0
    self.peak_in_flight = self.in_flight
    self.pool_waits.clear()
    self.query_times.clear()

  @asynccontextmanager
  async def track_request(self) -> AsyncIterator[None]:
    """요청 하나가 처리되는 동안 in_flight를 올려 둔다."""
    self.requests += 1
    self.in_flight += 1
    self.peak_in_flight = max(self.peak_in_flight, self.in_flight)
    try:
      yield
    finally:
      self.in_flight -= 1

  def summary(self) -> dict:
    """측정 구간의 요약을 dict로 돌려준다."""
    return {
      "requests": self.requests,
      "in_flight": self.in_flight,
      "peak_in_flight": self.peak_in_flight,
      "pool_wait_p50_ms": percentile_ms(self.pool_waits, 50),
      "pool_wait_p95_ms": percentile_ms(self.pool_waits, 95),
      "query_p50_ms": percentile_ms(self.query_times, 50),
      "query_p95_ms": percentile_ms(self.query_times, 95),
    }


def elapsed_since(start: float) -> float:
  """start(perf_counter 값) 이후 지난 초를 돌려준다."""
  return time.perf_counter() - start
