"""모든 실습이 함께 쓰는 S3 연결과 측정 도구."""

import os
import re
import statistics
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import boto3
import duckdb
from botocore.config import Config
from botocore.exceptions import ClientError
from pyarrow.fs import S3FileSystem

BUCKET = "parquet-lab"


class NotEmulatorError(RuntimeError):
  """emulator가 아닌 곳으로 요청이 나가려 할 때 던진다."""


# 이 줄이 없으면 emulator.env를 빠뜨렸을 때 셸의 실제 AWS 프로파일로 쓰기 요청이 나간다
if urlsplit(os.environ.get("AWS_ENDPOINT_URL", "")).hostname != "127.0.0.1":
  raise NotEmulatorError("AWS_ENDPOINT_URL이 emulator가 아닙니다. source ../emulator.env를 먼저 실행하세요")


def s3_client():  # noqa: ANN201 boto3 client는 실행 중에 만들어지는 타입이다
  """emulator에 붙는 boto3 client를 돌려준다."""
  return boto3.client("s3", config=Config(s3={"addressing_style": "path"}))


def ensure_bucket() -> None:
  """실습 버킷이 없으면 만든다."""
  try:
    s3_client().create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": os.environ["AWS_REGION"]})
  except ClientError as error:
    if error.response["Error"]["Code"] != "BucketAlreadyOwnedByYou":
      raise


def credentials() -> tuple[str, str]:
  """emulator가 이번 실행에서 만든 access key와 secret key를 읽는다."""
  found = boto3.Session().get_credentials()
  if found is None:
    raise NotEmulatorError("자격 증명이 없습니다. emulator가 떠 있는지 확인하세요")
  return found.access_key, found.secret_key


def arrow_s3() -> S3FileSystem:
  """pyarrow용 S3 파일 시스템을 돌려준다."""
  access_key, secret_key = credentials()
  return S3FileSystem(
    access_key=access_key,
    secret_key=secret_key,
    region=os.environ["AWS_REGION"],
    endpoint_override=urlsplit(os.environ["AWS_ENDPOINT_URL"]).netloc,
    tls_ca_file_path=str(Path(os.environ["AWS_CA_BUNDLE"]).expanduser()),
  )


def duckdb_s3() -> duckdb.DuckDBPyConnection:
  """S3를 읽는 DuckDB 연결을 돌려준다. 캐시를 꺼서 매번 같은 요청이 나가게 한다."""
  access_key, secret_key = credentials()
  con = duckdb.connect()
  con.execute("INSTALL httpfs; LOAD httpfs; SET enable_external_file_cache=false; SET threads=6")
  con.execute(f"SET ca_cert_file='{Path(os.environ['AWS_CA_BUNDLE']).expanduser()}'")
  con.execute(
    f"""CREATE SECRET (TYPE s3, KEY_ID '{access_key}', SECRET '{secret_key}', REGION '{os.environ["AWS_REGION"]}',
    ENDPOINT '{urlsplit(os.environ["AWS_ENDPOINT_URL"]).netloc}', URL_STYLE 'path', USE_SSL true)"""
  )
  return con


@dataclass
class QueryResult:
  """쿼리 하나의 결과값과 S3에서 쓴 비용."""

  value: object
  seconds: float
  get: int
  mib: float
  row_groups: str


def to_mib(amount: str, unit: str) -> float:
  """DuckDB가 사람이 읽게 쓴 크기를 MiB로 바꾼다."""
  scale = {"bytes": 1 / 1024 / 1024, "KiB": 1 / 1024, "MiB": 1.0, "GiB": 1024.0}
  return float(amount) * scale[unit]


def run_query(sql: str, repeat: int = 3) -> QueryResult:
  """쿼리를 반복 실행해 중앙값 시간을 재고, EXPLAIN ANALYZE로 요청 수와 전송량을 읽는다."""
  times = []
  for _ in range(repeat):
    con = duckdb_s3()
    started = time.perf_counter()
    value = con.execute(sql).fetchall()
    times.append(time.perf_counter() - started)
  plan = duckdb_s3().execute(f"EXPLAIN ANALYZE {sql}").fetchall()[0][1]
  received = re.search(r"in: ([\d.]+) (\w+)", plan)
  get = re.search(r"#GET: (\d+)", plan)
  groups = re.search(r"Row Groups Scanned: (\d+ / \d+)", plan)
  return QueryResult(value, statistics.median(times), int(get[1]), to_mib(*received.groups()), groups[1] if groups else "-")


def size_mib(key: str) -> float:
  """S3 객체 하나의 크기를 MiB로 돌려준다."""
  return s3_client().head_object(Bucket=BUCKET, Key=key)["ContentLength"] / 1024 / 1024
