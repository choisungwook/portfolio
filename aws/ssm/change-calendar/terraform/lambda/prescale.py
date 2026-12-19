"""Change Calendar 상태에 맞춰 HPA minReplicas와 Deployment replicas를 조정한다."""

import base64
import json
import os
import ssl
import urllib.request

import boto3
from botocore.signers import RequestSigner

REGION = os.environ.get("AWS_REGION", "ap-northeast-2")
TOKEN_TTL_SECONDS = 60


def build_patch(target: dict, state: str) -> tuple[str, dict]:
  """대상 하나와 캘린더 상태를 받아 Kubernetes API 경로와 merge patch 본문을 돌려준다.

  CLOSED(캘린더 이벤트 진행 중)면 scaled, OPEN이면 baseline 값을 쓴다.
  """
  replicas = target["scaled"] if state == "CLOSED" else target["baseline"]
  namespace, name = target["namespace"], target["name"]
  if target["kind"] == "hpa":
    path = f"/apis/autoscaling/v2/namespaces/{namespace}/horizontalpodautoscalers/{name}"
    return path, {"spec": {"minReplicas": replicas}}
  path = f"/apis/apps/v1/namespaces/{namespace}/deployments/{name}/scale"
  return path, {"spec": {"replicas": replicas}}


def eks_token(cluster_name: str) -> str:
  """Lambda role로 서명한 STS GetCallerIdentity URL을 EKS bearer token으로 만든다."""
  session = boto3.session.Session()
  sts = session.client("sts", region_name=REGION)
  signer = RequestSigner(sts.meta.service_model.service_id, REGION, "sts", "v4", session.get_credentials(), session.events)
  request = {
    "method": "GET",
    "url": f"https://sts.{REGION}.amazonaws.com/?Action=GetCallerIdentity&Version=2011-06-15",
    "body": {},
    "headers": {"x-k8s-aws-id": cluster_name},
    "context": {},
  }
  url = signer.generate_presigned_url(request, region_name=REGION, expires_in=TOKEN_TTL_SECONDS, operation_name="")
  return "k8s-aws-v1." + base64.urlsafe_b64encode(url.encode()).decode().rstrip("=")


def patch(path: str, body: dict, token: str) -> dict:
  """Kubernetes API에 merge patch를 보내고 응답 객체를 돌려준다."""
  context = ssl.create_default_context(cadata=base64.b64decode(os.environ["CLUSTER_CA"]).decode())
  request = urllib.request.Request(
    os.environ["CLUSTER_ENDPOINT"] + path,
    data=json.dumps(body).encode(),
    method="PATCH",
    headers={"Authorization": f"Bearer {token}", "Content-Type": "application/merge-patch+json"},
  )
  with urllib.request.urlopen(request, context=context, timeout=10) as response:
    return json.load(response)


def handler(event: dict, _context: object) -> dict:
  """캘린더 상태를 조회해 모든 대상을 그 상태에 맞는 값으로 patch한다.

  이벤트의 detail.state는 로그로만 남기고 GetCalendarState 결과를 따른다.
  이벤트가 늦게 오거나 주기 실행으로 호출돼도 결과가 같아지게 하기 위해서다.
  forceState는 캘린더 전환을 기다리지 않고 시험할 때만 쓴다.
  """
  calendar = boto3.client("ssm").get_calendar_state(CalendarNames=[os.environ["CALENDAR_NAME"]])
  state = event.get("forceState") or calendar["State"]
  token = eks_token(os.environ["CLUSTER_NAME"])
  applied = []
  for target in json.loads(os.environ["SCALE_TARGETS"]):
    path, body = build_patch(target, state)
    patch(path, body, token)
    applied.append({"kind": target["kind"], "namespace": target["namespace"], "name": target["name"], **body["spec"]})
  result = {"eventState": event.get("detail", {}).get("state"), "calendarState": calendar["State"], "appliedState": state, "applied": applied}
  print(json.dumps(result))
  return result


if __name__ == "__main__":
  hpa = {"kind": "hpa", "namespace": "a", "name": "h", "baseline": 2, "scaled": 4}
  deployment = {"kind": "deployment", "namespace": "a", "name": "d", "baseline": 2, "scaled": 4}
  assert build_patch(hpa, "CLOSED") == ("/apis/autoscaling/v2/namespaces/a/horizontalpodautoscalers/h", {"spec": {"minReplicas": 4}})
  assert build_patch(hpa, "OPEN")[1] == {"spec": {"minReplicas": 2}}
  assert build_patch(deployment, "CLOSED") == ("/apis/apps/v1/namespaces/a/deployments/d/scale", {"spec": {"replicas": 4}})
  print("ok")
