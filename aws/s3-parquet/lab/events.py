"""주문 이벤트 데이터를 같은 seed로 배치마다 만든다."""

from collections.abc import Iterator

import numpy as np
import pyarrow as pa

BATCH_ROWS = 500_000
START_MS = 1_793_491_200_000  # 2026-11-01T00:00:00Z
MONTH_MS = 30 * 24 * 3600 * 1000
COUNTRIES = np.array(["KR", "JP", "US", "VN", "TH", "SG", "DE", "FR"])
STATUSES = np.array(["DELIVERED", "SHIPPED", "PAID", "CANCELLED", "REFUNDED"])


def session_ids(rng: np.random.Generator, rows: int) -> pa.Array:
  """UUID 모양의 무작위 문자열을 만든다. 압축이 통하지 않는 열이다."""
  hexes = rng.bytes(rows * 16).hex()
  parts = (hexes[i : i + 32] for i in range(0, len(hexes), 32))
  return pa.array([f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}" for h in parts])


def make_batch(first_id: int, rows: int, total: int) -> pa.RecordBatch:
  """first_id부터 시작하는 주문 rows건을 시간순으로 만든다."""
  rng = np.random.default_rng(first_id)
  ids = np.arange(first_id, first_id + rows)
  jitter = rng.integers(0, MONTH_MS // total + 1, rows)
  return pa.record_batch(
    {
      "order_id": ids,
      "event_time": pa.array(START_MS + ids * MONTH_MS // total + jitter, pa.timestamp("ms")),
      "country": COUNTRIES[rng.choice(8, rows, p=[0.5, 0.15, 0.12, 0.08, 0.06, 0.04, 0.03, 0.02])],
      "status": STATUSES[rng.choice(5, rows, p=[0.7, 0.12, 0.1, 0.05, 0.03])],
      "product_id": (rng.pareto(1.2, rows) * 50).astype(np.int64) % 10_000,
      "quantity": rng.integers(1, 6, rows),
      "amount": np.round(rng.gamma(2.0, 20_000, rows), 2),
      "user_id": rng.integers(1, 1_000_001, rows),
      "session_id": session_ids(rng, rows),
    }
  )


def batches(total: int) -> Iterator[pa.RecordBatch]:
  """전체 total행을 BATCH_ROWS씩 나눠 하나씩 내놓는다."""
  for first in range(0, total, BATCH_ROWS):
    yield make_batch(first, min(BATCH_ROWS, total - first), total)


SCHEMA = make_batch(0, 1, 1).schema
