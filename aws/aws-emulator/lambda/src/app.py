"""Calculate an order total and store it in DynamoDB."""

import os

import boto3

from pricing import order_total


def handler(event: dict, context: object) -> dict[str, str]:
  """Store {order_id, total} in TABLE_NAME and return the same pair."""
  total = order_total(event["qty"], event["price"])
  boto3.client("dynamodb").put_item(
    TableName=os.environ["TABLE_NAME"],
    Item={"order_id": {"S": event["order_id"]}, "total": {"S": total}},
  )
  return {"order_id": event["order_id"], "total": total}
