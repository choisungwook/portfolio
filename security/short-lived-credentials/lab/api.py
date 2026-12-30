"""리소스 서버. SigV4 서명이나 bearer token을 요청마다 검증한다."""

import hmac
import time
from datetime import UTC, datetime
from typing import Any

from common import DeniedError, JsonHandler, log
from sigv4 import expected_signature, parse_authorization
from sts import CREDENTIALS, INSTALLATION_TOKENS, Credential

MAX_REQUEST_AGE = 300


def check_not_expired(credential: Credential) -> None:
  """만료 시각이 있으면 현재 시각과 비교한다."""
  if credential.expires_at is not None and credential.expires_at <= time.time():
    late = time.time() - credential.expires_at
    raise DeniedError(403, "ExpiredToken", f"만료 후 {late:.1f}초 지남")


def check_request_age(amz_date: str) -> None:
  """서명 시각이 5분을 벗어난 요청을 거절한다."""
  signed_at = datetime.strptime(amz_date, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
  age = abs((datetime.now(UTC) - signed_at).total_seconds())
  if age > MAX_REQUEST_AGE:
    raise DeniedError(403, "RequestExpired", f"서명한 지 {age:.0f}초 지남, 허용 {MAX_REQUEST_AGE}초")


def authenticate_sigv4(handler: JsonHandler, body: bytes) -> tuple[str, Credential]:
  """키 조회, session token, 만료, 요청 시각, 서명 순으로 확인한다."""
  headers = {name.lower(): value for name, value in handler.headers.items()}
  key_id = parse_authorization(headers["authorization"])["Credential"].split("/")[0]
  credential = CREDENTIALS.get(key_id)
  if credential is None:
    raise DeniedError(403, "InvalidClientTokenId", f"모르는 키 {key_id}")
  if headers.get("x-amz-security-token") != credential.session_token:
    raise DeniedError(403, "InvalidClientTokenId", "session token 없음 또는 불일치")
  check_not_expired(credential)
  check_request_age(headers["x-amz-date"])
  expected = expected_signature(handler.command, handler.path, headers, body, credential.secret)
  if not hmac.compare_digest(expected, parse_authorization(headers["authorization"])["Signature"]):
    raise DeniedError(403, "SignatureDoesNotMatch", "서명 뒤에 요청 내용이 바뀜")
  return key_id, credential


def orders(handler: JsonHandler, body: bytes) -> dict:
  """서명된 요청을 인증하고 권한을 확인한 뒤 처리한다."""
  key_id, credential = authenticate_sigv4(handler, body)
  action = f"{handler.command} {handler.path}"
  if action not in credential.actions:
    raise DeniedError(403, "AccessDenied", f"{action} 권한 없음")
  left = "없음" if credential.expires_at is None else f"{credential.expires_at - time.time():.1f}s"
  log("API", "ALLOW", key=key_id, who=credential.principal, action=f'"{action}"', expires_in=left)
  return {"ok": True, "principal": credential.principal}


def repository(handler: JsonHandler, body: bytes) -> dict:
  """bearer token의 만료와 저장소 범위를 확인한다."""
  record = INSTALLATION_TOKENS.get(handler.headers.get("Authorization", "").removeprefix("Bearer "))
  if record is None or record["expires_at"] <= time.time():
    raise DeniedError(401, "BadCredentials", "모르는 token 또는 만료")
  name = handler.path.removeprefix("/repos/")
  if name not in record["repositories"]:
    raise DeniedError(404, "NotFound", f"token 범위 밖의 저장소 {name}")
  log("API", "ALLOW", who=f"app:{record['app']}", repo=name)
  return {"ok": True, "repository": name}


class ApiHandler(JsonHandler):
  """리소스 서버의 경로 표."""

  actor = "API"
  routes: dict[tuple[str, str], Any] = {
    ("GET", "/orders"): orders,
    ("POST", "/orders"): orders,
    ("DELETE", "/orders"): orders,
    ("GET", "/repos/shop-chart"): repository,
    ("GET", "/repos/payroll"): repository,
  }
