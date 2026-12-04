"""Parquet이 불리한 경우를 잰다. 사용: uv run bad_cases.py {tiny|small-files|lookup|update|truncated|random|wide}."""

import io
import json
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.csv as pacsv
import pyarrow.parquet as pq

from common import BUCKET, arrow_s3, run_query, s3_client
from events import SCHEMA, batches, make_batch

MIB = 1024 * 1024


def parquet_bytes(table: pa.Table, compression: str = "zstd", **options: object) -> bytes:
  """Parquet으로 쓴 바이트를 돌려준다."""
  buffer = io.BytesIO()
  pq.write_table(table, buffer, compression=compression, **options)
  return buffer.getvalue()


def csv_bytes(table: pa.Table) -> bytes:
  """CSV로 쓴 바이트를 돌려준다."""
  buffer = io.BytesIO()
  pacsv.write_csv(table, buffer)
  return buffer.getvalue()


def tiny() -> None:
  """행이 적을 때 CSV와 Parquet 크기를 비교한다."""
  for rows in (1, 10, 100, 1_000, 10_000):
    table = pa.table(make_batch(0, rows, 3_000_000).to_pydict(), SCHEMA)
    print(f"{rows:>6} rows  csv {len(csv_bytes(table)):>8} B  parquet {len(parquet_bytes(table)):>8} B")


def upload_small_files(rows_per_file: int) -> None:
  """300만 행을 작은 파일로 나눠 올린다."""

  def put(index_and_table: tuple[int, pa.Table]) -> None:
    index, table = index_and_table
    client.put_object(Bucket=BUCKET, Key=f"small/{index:04}.parquet", Body=parquet_bytes(table))

  client = s3_client()
  slices = (pa.table(batch.slice(at, rows_per_file)) for batch in batches(3_000_000) for at in range(0, batch.num_rows, rows_per_file))
  with ThreadPoolExecutor(8) as pool:
    list(pool.map(put, enumerate(slices)))


def small_files() -> None:
  """같은 행이 파일 1개일 때와 1,500개일 때를 비교한다."""
  if "Contents" not in s3_client().list_objects_v2(Bucket=BUCKET, Prefix="small/", MaxKeys=1):
    upload_small_files(2_000)
  for path in ("events.parquet", "small/*.parquet"):
    result = run_query(f"SELECT count(*), round(sum(amount)) FROM 's3://{BUCKET}/{path}'")
    print(f"{path:<16} GET {result.get:>5}  {result.mib:>6.1f} MiB  {result.seconds:>6.2f}s  {result.value[0]}")
  listing = s3_client().get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix="small/")
  print(f"small/ total {sum(o['Size'] for page in listing for o in page['Contents']) / MIB:.1f} MiB")


def lookup() -> None:
  """주문 한 건을 order_id로 읽는다. Parquet과 주문별 JSON 객체를 비교한다."""
  order = 1_234_567
  table = pq.read_table(f"{BUCKET}/events.parquet", filesystem=arrow_s3(), filters=[("order_id", "=", order)])
  s3_client().put_object(Bucket=BUCKET, Key=f"orders/{order}.json", Body=json.dumps(table.to_pylist()[0], default=str))
  result = run_query(f"SELECT * FROM 's3://{BUCKET}/events.parquet' WHERE order_id = {order}")
  print(f"parquet  GET {result.get}  {result.mib * 1024:>8.1f} KiB  {result.seconds * 1000:>6.1f} ms  row groups {result.row_groups}")
  client = s3_client()
  client.head_bucket(Bucket=BUCKET)
  started = time.perf_counter()
  body = client.get_object(Bucket=BUCKET, Key=f"orders/{order}.json")["Body"].read()
  print(f"json     GET 1  {len(body) / 1024:>8.1f} KiB  {(time.perf_counter() - started) * 1000:>6.1f} ms")


def update() -> None:
  """주문 한 건의 status만 바꾼다. 객체를 통째로 다시 써야 한다."""
  key, order = f"{BUCKET}/events.parquet", 1_234_567
  started = time.perf_counter()
  table = pq.read_table(key, filesystem=arrow_s3())
  status = pc.if_else(pc.equal(table["order_id"], order), "REFUNDED", table["status"])
  changed = table.set_column(table.schema.get_field_index("status"), "status", status)
  pq.write_table(changed, f"{BUCKET}/updated.parquet", filesystem=arrow_s3(), compression="zstd", row_group_size=500_000)
  size = s3_client().head_object(Bucket=BUCKET, Key="updated.parquet")["ContentLength"] / MIB
  different = pc.sum(pc.not_equal(table["status"], changed["status"])).as_py()
  print(f"changed rows {different}, rewritten {size:.1f} MiB, {time.perf_counter() - started:.1f}s")


def count_rows(name: str, read: object) -> None:
  """파일을 읽어 행 수나 오류를 출력한다."""
  try:
    print(f"{name}: readable rows {read().num_rows}")
  except (pa.ArrowInvalid, OSError) as error:
    print(f"{name}: {str(error).split(': ', 1)[-1][:80]}")


def truncated() -> None:
  """쓰다가 끊긴 파일을 흉내 내 앞 절반만 남기고 읽는다."""
  table = pa.table(make_batch(0, 100_000, 3_000_000))
  folder = Path(tempfile.mkdtemp())
  for name, data in (("half.csv", csv_bytes(table)), ("half.parquet", parquet_bytes(table))):
    cut = data[: len(data) // 2]
    folder.joinpath(name).write_bytes(cut[: cut.rfind(b"\n") + 1] if name.endswith("csv") else cut)
  count_rows("half.csv", lambda: pacsv.read_csv(folder / "half.csv"))
  count_rows("half.parquet", lambda: pq.read_table(folder / "half.parquet"))


def random_data() -> None:
  """이미 압축됐거나 무작위인 데이터에서 크기와 시간을 잰다."""
  rng = np.random.default_rng(7)
  blobs = pa.table({"image": [rng.bytes(64 * 1024) for _ in range(1_000)]})
  floats = pa.table({"embedding": rng.standard_normal(8_000_000).astype(np.float32)})
  for name, table, raw in (("jpeg-like blobs", blobs, 1_000 * 64 * 1024), ("float32 embedding", floats, 32_000_000)):
    for compression, dictionary in (("none", True), ("none", False), ("zstd", False)):
      size = len(parquet_bytes(table, compression, use_dictionary=dictionary))
      print(f"{name:<18} raw {raw / MIB:.1f} MiB  {compression:<5} dictionary={dictionary!s:<6} {size / MIB:.1f} MiB")


def wide() -> None:
  """열이 5,000개인 파일에서 열 하나를 읽는다."""
  rng = np.random.default_rng(3)
  table = pa.table({f"c{i}": rng.random(1_000) for i in range(5_000)})
  for groups in (1, 10):
    key = f"wide-{groups}.parquet"
    pq.write_table(table, f"{BUCKET}/{key}", filesystem=arrow_s3(), row_group_size=1_000 // groups)
    footer = pq.read_metadata(f"{BUCKET}/{key}", filesystem=arrow_s3()).serialized_size
    result = run_query(f"SELECT round(sum(c42), 3) FROM 's3://{BUCKET}/{key}'")
    print(f"row groups {groups:>2}  footer {footer / MIB:.2f} MiB  one column reads {result.mib:.2f} MiB, data itself {8_000 / 1024:.1f} KiB")


CASES = {"tiny": tiny, "small-files": small_files, "lookup": lookup, "update": update, "truncated": truncated, "random": random_data, "wide": wide}

if __name__ == "__main__":
  CASES[sys.argv[1]]()
