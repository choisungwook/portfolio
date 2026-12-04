"""S3의 Parquet 객체에서 footer만 Range GET으로 읽는다. 사용: uv run inspect_footer.py <key>."""

import io
import sys

import pyarrow.parquet as pq

from common import BUCKET, s3_client


def get_range(key: str, byte_range: str) -> bytes:
  """객체의 일부 바이트만 읽는다."""
  return s3_client().get_object(Bucket=BUCKET, Key=key, Range=f"bytes={byte_range}")["Body"].read()


def read_footer(key: str) -> tuple[bytes, int]:
  """마지막 8바이트로 footer 길이를 구하고 footer를 읽는다."""
  tail = get_range(key, "-8")
  length = int.from_bytes(tail[:4], "little")
  print(f"last 8 bytes: {tail!r} -> footer length {length}, magic {tail[4:].decode()}")
  return get_range(key, f"-{length + 8}"), length


def print_row_groups(meta: pq.FileMetaData, column: int) -> None:
  """row group마다 열 하나의 최소, 최대를 출력한다."""
  for index in range(meta.num_row_groups):
    chunk = meta.row_group(index).column(column)
    print(f"  row group {index}: {chunk.path_in_schema} {chunk.statistics.min} ~ {chunk.statistics.max}")


def print_columns(meta: pq.FileMetaData) -> None:
  """첫 row group의 column chunk 위치와 크기, encoding을 출력한다."""
  print(f"  {'column':<12}{'offset':>10}{'plain':>12}{'stored':>12}  encodings")
  for index in range(meta.num_columns):
    chunk = meta.row_group(0).column(index)
    start = chunk.dictionary_page_offset or chunk.data_page_offset
    print(f"  {chunk.path_in_schema:<12}{start:>10}{chunk.total_uncompressed_size:>12}{chunk.total_compressed_size:>12}  {','.join(chunk.encodings)}")


def main() -> None:
  """footer를 읽어 파일 구조를 출력한다."""
  footer, length = read_footer(sys.argv[1])
  meta = pq.read_metadata(io.BytesIO(b"PAR1" + footer))
  print(f"rows {meta.num_rows}, row groups {meta.num_row_groups}, columns {meta.num_columns}, footer {length} bytes")
  print_columns(meta)
  print_row_groups(meta, meta.schema.names.index("event_time"))
  print_row_groups(meta, meta.schema.names.index("user_id"))


if __name__ == "__main__":
  main()
