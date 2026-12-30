"""단기 자격증명 발급자. ID token이나 App JWT를 검증하고 만료가 있는 자격증명으로 바꾼다."""

import json
import secrets
import time
from dataclasses import dataclass
from typing import Any

import jwt
from common import IDP_URL, DeniedError, JsonHandler, call, log, mask

TRUST_POLICY = {
  "role": "deploy-role",
  "issuer": IDP_URL,
  "audience": "sts.lab.local",
  "subject": "repo:akbun/shop:ref:refs/heads/main",
  "actions": ["GET /orders", "POST /orders"],
}
STATIC_KEY_ID = "AKIALABSTATICKEY0001"


@dataclass
class Credential:
  """리소스 서버가 요청을 검증할 때 찾아보는 자격증명."""

  secret: str
  principal: str
  actions: list[str]
  session_token: str | None = None
  expires_at: float | None = None


# 실제 AWS는 발급자와 리소스가 분산되어 있다. 실습은 한 프로세스의 dict를 함께 본다.
CREDENTIALS: dict[str, Credential] = {}
INSTALLATION_TOKENS: dict[str, dict] = {}
APP_PUBLIC_KEYS: dict[str, Any] = {}


def fetch_public_key(token: str) -> Any:
  """discovery 문서를 따라가 token의 kid에 맞는 공개 키를 받는다."""
  _, config = call("GET", f"{TRUST_POLICY['issuer']}/.well-known/openid-configuration")
  _, key_set = call("GET", config["jwks_uri"])
  kid = jwt.get_unverified_header(token)["kid"]
  key = next((item for item in key_set["keys"] if item["kid"] == kid), None)
  if key is None:
    raise DeniedError(400, "InvalidIdentityToken", f"모르는 kid {kid}")
  return jwt.PyJWK(key).key


def verify_id_token(token: str) -> dict:
  """서명, iss, aud, exp를 확인하고 claim을 돌려준다."""
  try:
    claims = jwt.decode(
      token, fetch_public_key(token), algorithms=["RS256"], audience=TRUST_POLICY["audience"], issuer=TRUST_POLICY["issuer"], options={"require": ["exp"]}
    )
  except jwt.InvalidTokenError as error:
    raise DeniedError(400, "InvalidIdentityToken", str(error)) from error
  log("STS", "VERIFY_ID_TOKEN", signature="ok", iss="ok", aud="ok", exp="ok")
  return claims


def assume_role(handler: JsonHandler, body: bytes) -> dict:
  """ID token의 sub가 신뢰 정책과 맞으면 만료가 있는 키 한 벌을 발급한다."""
  request = json.loads(body)
  claims = verify_id_token(request["id_token"])
  if claims["sub"] != TRUST_POLICY["subject"]:
    raise DeniedError(403, "AccessDenied", f"신뢰 정책에 없는 sub {claims['sub']}")
  log("STS", "MATCH_TRUST_POLICY", sub=claims["sub"], role=TRUST_POLICY["role"])
  ttl = request["duration_seconds"]
  key_id = "ASIA" + secrets.token_hex(8).upper()
  credential = Credential(
    secret=secrets.token_urlsafe(30),
    principal=f"{TRUST_POLICY['role']}/{request['session_name']}",
    actions=TRUST_POLICY["actions"],
    session_token=secrets.token_urlsafe(32),
    expires_at=time.time() + ttl,
  )
  CREDENTIALS[key_id] = credential
  log("STS", "ISSUE_TEMP_CREDENTIAL", key=key_id, session=request["session_name"], ttl=f"{ttl}s")
  return {
    "access_key_id": key_id,
    "secret_access_key": credential.secret,
    "session_token": credential.session_token,
    "expires_at": credential.expires_at,
  }


def installation_token(handler: JsonHandler, body: bytes) -> dict:
  """App 개인 키로 서명한 JWT를 확인하고 저장소 범위가 좁혀진 token을 발급한다."""
  app_jwt = handler.headers["Authorization"].removeprefix("Bearer ")
  app_id = jwt.decode(app_jwt, options={"verify_signature": False})["iss"]
  try:
    claims = jwt.decode(app_jwt, APP_PUBLIC_KEYS[app_id], algorithms=["RS256"], options={"require": ["exp"]})
  except (KeyError, jwt.InvalidTokenError) as error:
    raise DeniedError(401, "BadCredentials", str(error)) from error
  log("STS", "VERIFY_APP_JWT", app=app_id, signature="ok", jwt_ttl=f"{claims['exp'] - claims['iat']}s")
  request = json.loads(body)
  token = "ghs_" + secrets.token_urlsafe(24)
  INSTALLATION_TOKENS[token] = {**request, "app": app_id, "expires_at": time.time() + 3600}
  log("STS", "ISSUE_INSTALL_TOKEN", token=mask(token), repos=request["repositories"], ttl="3600s")
  return {"token": token}


class StsHandler(JsonHandler):
  """STS의 경로 표."""

  actor = "STS"
  routes: dict[tuple[str, str], Any] = {
    ("POST", "/assume-role-with-web-identity"): assume_role,
    ("POST", "/installation-token"): installation_token,
  }
