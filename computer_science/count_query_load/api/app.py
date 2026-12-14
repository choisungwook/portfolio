"""게시판 글 수를 COUNT 쿼리와 카운터 테이블로 각각 돌려주는 API."""

import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import asyncpg
from fastapi import FastAPI, HTTPException

from stats import RequestStats, elapsed_since

COUNT_SQL = "SELECT count(*) FROM posts WHERE board_id = $1"
COUNTER_TABLE_SQL = "SELECT post_count FROM board_post_counts WHERE board_id = $1"
POST_BY_ID_SQL = "SELECT id, board_id, title FROM posts WHERE id = $1"

stats = {
  "count": RequestStats(),
  "count_from_counter": RequestStats(),
  "post_by_id": RequestStats(),
}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
  """시작할 때 고정 크기 커넥션 풀을 열고, 종료할 때 닫는다."""
  pool_size = int(os.environ["DB_POOL_SIZE"])
  app.state.pool = await asyncpg.create_pool(os.environ["DATABASE_URL"], min_size=pool_size, max_size=pool_size)
  yield
  await app.state.pool.close()


app = FastAPI(lifespan=lifespan)


async def fetch_one(endpoint: RequestStats, sql: str, *args: int) -> asyncpg.Record | None:
  """pool에서 커넥션을 빌려 한 행을 읽고, 대기 시간과 쿼리 시간을 endpoint 통계에 기록한다."""
  async with endpoint.track_request():
    wait_start = time.perf_counter()
    async with app.state.pool.acquire() as conn:
      endpoint.pool_waits.append(elapsed_since(wait_start))
      query_start = time.perf_counter()
      row = await conn.fetchrow(sql, *args)
      endpoint.query_times.append(elapsed_since(query_start))
  return row


@app.get("/boards/{board_id}/posts/count")
async def count_posts(board_id: int) -> dict:
  """COUNT 쿼리로 게시판 글 수를 센다. 호출마다 인덱스 항목 50만 개를 읽는다."""
  row = await fetch_one(stats["count"], COUNT_SQL, board_id)
  return {"board_id": board_id, "count": row["count"]}


@app.get("/boards/{board_id}/posts/count-from-counter")
async def count_posts_from_counter(board_id: int) -> dict:
  """trigger가 갱신하는 카운터 테이블에서 글 수를 읽는다. 호출마다 한 행만 읽는다."""
  row = await fetch_one(stats["count_from_counter"], COUNTER_TABLE_SQL, board_id)
  if row is None:
    raise HTTPException(status_code=404)
  return {"board_id": board_id, "count": row["post_count"]}


@app.get("/posts/{post_id}")
async def get_post(post_id: int) -> dict:
  """PK로 글 하나를 읽는다. COUNT와 같은 pool을 쓰는 가벼운 API다."""
  row = await fetch_one(stats["post_by_id"], POST_BY_ID_SQL, post_id)
  if row is None:
    raise HTTPException(status_code=404)
  return dict(row)


@app.get("/stats")
async def read_stats() -> dict:
  """마지막 reset 이후의 요청 통계를 endpoint별로 돌려준다."""
  return {name: endpoint.summary() for name, endpoint in stats.items()}


@app.post("/stats/reset")
async def reset_stats() -> dict:
  """측정 구간을 새로 시작한다."""
  for endpoint in stats.values():
    endpoint.reset()
  return {"reset": True}
