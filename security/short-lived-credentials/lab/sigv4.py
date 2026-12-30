"""AWS SigV4 서명. 클라이언트는 botocore로 서명하고, 서버는 여기서 같은 계산을 다시 해 비교한다."""

import hashlib
import hmac
from datetime import datetime
from unittest import mock

import botocore.auth
from botocore.awsrequest import AWSRequest
from botocore.credentials import Credentials

REGION = "ap-northeast-2"
SERVICE = "execute-api"


def sign_request(method: str, url: str, body: bytes, key_id: str, secret: str, session_token: str | None, at: datetime) -> dict[str, str]:
  """AWS SDK(botocore)의 서명 구현으로 요청에 붙일 헤더를 만든다."""
  request = AWSRequest(method=method, url=url, data=body)
  signer = botocore.auth.SigV4Auth(Credentials(key_id, secret, session_token), SERVICE, REGION)
  with mock.patch.object(botocore.auth, "get_current_datetime", return_value=at.replace(tzinfo=None)):
    signer.add_auth(request)
  return dict(request.headers.items())


def parse_authorization(header: str) -> dict[str, str]:
  """Authorization 헤더를 Credential, SignedHeaders, Signature로 나눈다."""
  fields = header.removeprefix("AWS4-HMAC-SHA256 ").split(",")
  return dict(field.strip().split("=", 1) for field in fields)


def signing_key(secret: str, scope: str) -> bytes:
  """비밀 키에서 날짜, 리전, 서비스 순으로 서명 키를 유도한다."""
  key = ("AWS4" + secret).encode()
  for part in scope.split("/"):
    key = hmac.new(key, part.encode(), hashlib.sha256).digest()
  return key


def expected_signature(method: str, path: str, headers: dict[str, str], body: bytes, secret: str) -> str:
  """받은 요청과 보관 중인 비밀 키로 서명을 다시 계산한다."""
  auth = parse_authorization(headers["authorization"])
  scope = auth["Credential"].split("/", 1)[1]
  names = auth["SignedHeaders"]
  canonical_headers = "".join(f"{name}:{headers[name].strip()}\n" for name in names.split(";"))
  canonical = "\n".join([method, path, "", canonical_headers, names, hashlib.sha256(body).hexdigest()])
  to_sign = "\n".join(["AWS4-HMAC-SHA256", headers["x-amz-date"], scope, hashlib.sha256(canonical.encode()).hexdigest()])
  return hmac.new(signing_key(secret, scope), to_sign.encode(), hashlib.sha256).hexdigest()
