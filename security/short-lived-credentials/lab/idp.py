"""신원 발급자(IdP). OIDC discovery, JWKS, ID token, PKCE authorization code를 다룬다."""

import base64
import hashlib
import json
import secrets
import time
from typing import Any

import jwt
from common import IDP_URL, DeniedError, JsonHandler, log, mask
from cryptography.hazmat.primitives.asymmetric import rsa

KEY_ID = "idp-key-1"
SIGNING_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ID_TOKEN_TTL = 300
CODES: dict[str, dict] = {}
REFRESH_TOKENS: dict[str, dict] = {}


def sign_id_token(subject: str, audience: str, ttl: int = ID_TOKEN_TTL) -> str:
  """subject와 audience를 담은 ID token을 개인 키로 서명한다."""
  now = int(time.time())
  claims = {"iss": IDP_URL, "sub": subject, "aud": audience, "iat": now, "exp": now + ttl, "jti": secrets.token_hex(4)}
  return jwt.encode(claims, SIGNING_KEY, algorithm="RS256", headers={"kid": KEY_ID})


def discovery(handler: JsonHandler, body: bytes) -> dict:
  """검증자가 공개 키 위치를 찾는 문서를 돌려준다."""
  return {"issuer": IDP_URL, "jwks_uri": f"{IDP_URL}/jwks", "id_token_signing_alg_values_supported": ["RS256"]}


def jwks(handler: JsonHandler, body: bytes) -> dict:
  """공개 키만 돌려준다. 개인 키는 IdP 밖으로 나가지 않는다."""
  log("IdP", "SERVE_PUBLIC_KEY", kid=KEY_ID)
  public_key = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(SIGNING_KEY.public_key()))
  return {"keys": [{**public_key, "kid": KEY_ID, "use": "sig", "alg": "RS256"}]}


def issue_workload_token(handler: JsonHandler, body: bytes) -> dict:
  """실행 환경이 확인한 job 정보를 sub에 담아 ID token을 발급한다."""
  request = json.loads(body)
  subject = f"repo:{request['repo']}:ref:{request['ref']}"
  token = sign_id_token(subject, request["audience"])
  log("IdP", "ISSUE_ID_TOKEN", sub=subject, aud=request["audience"], ttl=f"{ID_TOKEN_TTL}s")
  return {"id_token": token}


def authorize(handler: JsonHandler, body: bytes) -> dict:
  """사용자 로그인이 끝났다고 보고 한 번만 쓰는 code를 발급한다."""
  request = json.loads(body)
  code = secrets.token_urlsafe(16)
  CODES[code] = {"user": request["user"], "challenge": request["code_challenge"], "expires": time.time() + 60}
  log("IdP", "ISSUE_CODE", user=request["user"], code=mask(code), challenge=mask(request["code_challenge"]))
  return {"code": code}


def pkce_challenge(verifier: str) -> str:
  """RFC 7636 S256 방식으로 verifier의 해시를 만든다."""
  digest = hashlib.sha256(verifier.encode()).digest()
  return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def redeem_code(request: dict) -> str:
  """code를 한 번만 받고 PKCE verifier를 확인한 뒤 사용자를 돌려준다."""
  grant = CODES.pop(request["code"], None)
  if grant is None or grant["expires"] < time.time():
    raise DeniedError(400, "invalid_grant", "이미 썼거나 만료된 code")
  if pkce_challenge(request["code_verifier"]) != grant["challenge"]:
    raise DeniedError(400, "invalid_grant", "PKCE verifier 불일치")
  log("IdP", "VERIFY_PKCE", user=grant["user"], result="ok")
  return grant["user"]


def rotate_refresh_token(request: dict) -> tuple[str, str]:
  """refresh token을 새것으로 바꾼다. 옛것이 다시 오면 같은 로그인의 token을 모두 끊는다."""
  record = REFRESH_TOKENS.get(request["refresh_token"])
  if record is None or record["revoked"]:
    raise DeniedError(400, "invalid_grant", "폐기된 refresh token")
  if record["used"]:
    for other in REFRESH_TOKENS.values():
      other["revoked"] = other["revoked"] or other["family"] == record["family"]
    raise DeniedError(400, "invalid_grant", "refresh token 재사용 감지, 로그인 전체 폐기")
  record["used"] = True
  return record["user"], record["family"]


def token(handler: JsonHandler, body: bytes) -> dict:
  """code나 refresh token을 짧은 access token과 새 refresh token으로 바꾼다."""
  request = json.loads(body)
  if request["grant_type"] == "authorization_code":
    user, family = redeem_code(request), secrets.token_hex(4)
  else:
    user, family = rotate_refresh_token(request)
  refresh_token = secrets.token_urlsafe(24)
  REFRESH_TOKENS[refresh_token] = {"user": user, "family": family, "used": False, "revoked": False}
  log("IdP", "ISSUE_TOKENS", user=user, grant=request["grant_type"], refresh=mask(refresh_token))
  return {"access_token": sign_id_token(user, "cli"), "refresh_token": refresh_token, "expires_in": ID_TOKEN_TTL}


class IdpHandler(JsonHandler):
  """IdP의 경로 표."""

  actor = "IdP"
  routes: dict[tuple[str, str], Any] = {
    ("GET", "/.well-known/openid-configuration"): discovery,
    ("GET", "/jwks"): jwks,
    ("POST", "/workload-token"): issue_workload_token,
    ("POST", "/authorize"): authorize,
    ("POST", "/token"): token,
  }
