# /// script
# requires-python = ">=3.12"
# dependencies = ["boto3"]
# ///
"""Invoke an order-total Lambda once and fail unless both the response and DynamoDB hold the expected total.

Usage: uv run probes/lambda_check.py <function name> <table name>
"""

import base64
import json
import sys
import uuid

import boto3

EXPECTED_TOTAL = "20.00"


def invoke(function_name: str, order_id: str) -> dict:
  """Invoke synchronously with a real JSON event and return the parsed payload. Exit on a function error."""
  event = {"order_id": order_id, "qty": 2, "price": "10.00"}
  response = boto3.client("lambda").invoke(FunctionName=function_name, Payload=json.dumps(event), LogType="Tail")
  payload = json.loads(response["Payload"].read())
  if "FunctionError" in response:
    log_tail = base64.b64decode(response["LogResult"]).decode()
    sys.exit(f"FAIL function error: {payload.get('errorType')}: {payload.get('errorMessage')}\n{log_tail}")
  return payload


def stored_total(table_name: str, order_id: str) -> str | None:
  """Read back the total the function wrote, or None when no item exists."""
  item = boto3.client("dynamodb").get_item(TableName=table_name, Key={"order_id": {"S": order_id}}, ConsistentRead=True).get("Item")
  return item["total"]["S"] if item else None


def main(function_name: str, table_name: str) -> None:
  """Compare the response and the stored item with EXPECTED_TOTAL."""
  order_id = f"check-{uuid.uuid4().hex[:8]}"
  returned = invoke(function_name, order_id)["total"]
  stored = stored_total(table_name, order_id)
  if returned != EXPECTED_TOTAL or stored != EXPECTED_TOTAL:
    sys.exit(f"FAIL wrong total: returned={returned!r} stored={stored!r} expected={EXPECTED_TOTAL!r}")
  print(f"PASS {function_name}: returned={returned} stored={stored}")


if __name__ == "__main__":
  if len(sys.argv) != 3:
    sys.exit("Usage: uv run probes/lambda_check.py <function name> <table name>")
  main(sys.argv[1], sys.argv[2])
