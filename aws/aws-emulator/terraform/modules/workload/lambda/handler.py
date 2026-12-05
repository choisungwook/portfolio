"""Update the status of an existing DynamoDB order."""

import os

import boto3


def handle(event: dict[str, str], context: object) -> dict[str, str]:
  """Set the order's status and return the stored value."""
  result = boto3.client("dynamodb").update_item(
    TableName=os.environ["TABLE_NAME"],
    Key={"order_id": {"S": event["order_id"]}},
    UpdateExpression="SET #status = :status",
    ConditionExpression="attribute_exists(order_id)",
    ExpressionAttributeNames={"#status": "status"},
    ExpressionAttributeValues={":status": {"S": event["status"]}},
    ReturnValues="ALL_NEW",
  )
  return {"status": result["Attributes"]["status"]["S"]}
