"""같은 300만 행을 옵션만 바꿔 쓰고 크기를 비교한다. 사용: uv run storage.py."""

import io
import uuid

import numpy as np
import pyarrow as pa
import pyarrow.csv as pc
import pyarrow.parquet as pq

from events import batches

ROWS = 3_000_000
DELTA = {"order_id": "DELTA_BINARY_PACKED", "event_time": "DELTA_BINARY_PACKED"}
NO_DICT = {"use_dictionary": False, "compression": "none"}
DICT_ONLY = {"use_dictionary": True, "compression": "none"}
TUNED = {"use_dictionary": ["country", "status", "product_id", "quantity", "user_id"], "column_encoding": DELTA}


def write(table: pa.Table, **options: object) -> tuple[float, pq.FileMetaData]:
  """메모리에 Parquet을 쓰고 MiB 크기와 metadata를 돌려준다."""
  buffer = io.BytesIO()
  pq.write_table(table, buffer, row_group_size=500_000, **options)
  return buffer.tell() / 1024 / 1024, pq.read_metadata(buffer)


def csv_mib(table: pa.Table) -> float:
  """CSV로 쓴 크기를 MiB로 돌려준다."""
  buffer = io.BytesIO()
  pc.write_csv(table, buffer)
  return buffer.tell() / 1024 / 1024


def binary_session(table: pa.Table) -> pa.Table:
  """36글자 session_id를 16바이트 binary로 바꾼다."""
  values = [uuid.UUID(text).bytes for text in table["session_id"].to_pylist()]
  return table.set_column(table.schema.get_field_index("session_id"), "session_id", pa.array(values, pa.binary(16)))


def compare_options(table: pa.Table, shuffled: pa.Table) -> None:
  """한 가지씩 바꾼 설정의 크기를 출력한다."""
  csv = csv_mib(table)
  print(f"{'csv':<42}{csv:>8.1f} MiB   100%")
  cases = [
    ("parquet PLAIN, no compression", table, NO_DICT),
    ("+ dictionary", table, DICT_ONLY),
    ("+ dictionary, snappy", table, {"compression": "snappy"}),
    ("+ dictionary, zstd", table, {"compression": "zstd"}),
    ("+ delta(order_id, event_time), zstd", table, TUNED | {"compression": "zstd"}),
    ("+ delta, zstd, session_id as 16 bytes", binary_session(table), TUNED | {"compression": "zstd"}),
    ("same delta, zstd but shuffled rows", shuffled, TUNED | {"compression": "zstd"}),
  ]
  for name, data, options in cases:
    size, _ = write(data, **options)
    print(f"{name:<42}{size:>8.1f} MiB{size / csv:>7.0%}")


def column_mib(meta: pq.FileMetaData, column: int) -> float:
  """열 하나가 모든 row group에서 차지하는 MiB를 더한다."""
  return sum(meta.row_group(g).column(column).total_compressed_size for g in range(meta.num_row_groups)) / 1024 / 1024


def compare_columns(table: pa.Table) -> None:
  """열마다 어느 단계에서 줄었는지 출력한다."""
  metas = [write(table, **o)[1] for o in (NO_DICT, DICT_ONLY, {"compression": "zstd"}, TUNED | {"compression": "zstd"})]
  print(f"\n{'column (MiB)':<14}{'csv':>8}{'plain':>8}{'+dict':>8}{'+zstd':>8}{'+delta':>8}")
  for index, name in enumerate(table.column_names):
    sizes = [csv_mib(table.select([name]))] + [column_mib(meta, index) for meta in metas]
    print(f"{name:<14}" + "".join(f"{size:>8.2f}" for size in sizes))


def main() -> None:
  """데이터를 만들고 두 비교를 출력한다."""
  table = pa.Table.from_batches(batches(ROWS))
  shuffled = table.take(pa.array(np.random.default_rng(1).permutation(ROWS)))
  compare_options(table, shuffled)
  compare_columns(table)


if __name__ == "__main__":
  main()
