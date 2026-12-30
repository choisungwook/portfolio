# /// script
# requires-python = ">=3.12"
# dependencies = ["pyjwt[crypto]==2.15.1", "botocore==1.45.10"]
# ///
"""영구 키와 단기 자격증명의 발급, 사용, 만료, 탈취를 로그로 보여 주는 실습."""

import argparse
import json
import secrets
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import jwt
import sts
from api import ApiHandler
from common import API_URL, IDP_URL, STS_URL, call, log, mask, serve
from cryptography.hazmat.primitives.asymmetric import rsa
from idp import IdpHandler, pkce_challenge
from sigv4 import sign_request
from sts import STATIC_KEY_ID, Credential, StsHandler

AUDIENCE = "sts.lab.local"


def result(status: int, body: dict, actor: str = "Client") -> None:
  """요청한 쪽이 받은 응답을 남긴다."""
  log(actor, "RESULT", http=status, body=json.dumps(body, ensure_ascii=False))


def get_id_token(repo: str = "akbun/shop", audience: str = AUDIENCE) -> str:
  """CI job 역할로 IdP에서 ID token을 받는다."""
  log("Client", "PROVE_IDENTITY", repo=repo, aud=audience)
  return call("POST", f"{IDP_URL}/workload-token", {"repo": repo, "ref": "refs/heads/main", "audience": audience})[1]["id_token"]


def exchange(id_token: str, ttl: int = 3600) -> tuple[int, dict]:
  """ID token을 단기 자격증명으로 바꾼다."""
  body = {"id_token": id_token, "session_name": "job-1001", "duration_seconds": ttl}
  return call("POST", f"{STS_URL}/assume-role-with-web-identity", body)


def signed_headers(credential: dict, method: str = "GET", body: bytes = b"", at: datetime | None = None) -> dict[str, str]:
  """자격증명으로 /orders 요청에 서명한다."""
  return sign_request(
    method,
    f"{API_URL}/orders",
    body,
    credential["access_key_id"],
    credential["secret_access_key"],
    credential.get("session_token"),
    at or datetime.now(UTC),
  )


def send(headers: dict[str, str], method: str = "GET", body: bytes | None = None, actor: str = "Client") -> int:
  """서명된 요청을 보내고 결과를 남긴다."""
  status, payload = call(method, f"{API_URL}/orders", body, headers)
  result(status, payload, actor)
  return status


def new_credential(ttl: int = 3600) -> dict:
  """신원 증명부터 발급까지 한 번에 실행한다."""
  return exchange(get_id_token(), ttl)[1]


def scenario_static() -> list[int]:
  """영구 키: 발급 과정도 만료도 없다."""
  secret = secrets.token_urlsafe(30)
  sts.CREDENTIALS[STATIC_KEY_ID] = Credential(secret, "user/ci-bot", sts.TRUST_POLICY["actions"])
  key = {"access_key_id": STATIC_KEY_ID, "secret_access_key": secret}
  log("Client", "READ_FROM_DISK", file="~/.aws/credentials", key=STATIC_KEY_ID)
  mine = send(signed_headers(key))
  log("Thief", "COPY_KEY", key=STATIC_KEY_ID)
  return [mine, send(signed_headers(key), actor="Thief")]


def scenario_exchange() -> list[int]:
  """단기 자격증명: 신원 증명, 검증, 발급, 사용, 만료."""
  credential = new_credential(ttl=2)
  first = send(signed_headers(credential))
  log("Client", "WAIT", seconds=2.5)
  time.sleep(2.5)
  return [first, send(signed_headers(credential))]


def scenario_trust() -> list[int]:
  """신뢰 정책: 다른 저장소와 다른 aud는 자격증명을 받지 못한다."""
  statuses = []
  for repo, audience in (("attacker/shop", AUDIENCE), ("akbun/shop", "other-service")):
    status, body = exchange(get_id_token(repo, audience))
    result(status, body)
    statuses.append(status)
  return statuses


def scenario_sigv4() -> list[int]:
  """SigV4: 변조와 오래된 요청은 막고, 5분 안의 같은 요청은 서명만으로 막지 못한다."""
  credential = new_credential()
  body = b'{"item":"book","qty":1}'
  headers = signed_headers(credential, "POST", body)
  log("Client", "SIGN_REQUEST", authorization=f'"{headers["Authorization"][:60]}..."')
  original = send(headers, "POST", body)
  log("Thief", "TAMPER_BODY", qty="1->999")
  tampered = send(headers, "POST", b'{"item":"book","qty":999}', "Thief")
  log("Thief", "REPLAY_SAME_REQUEST")
  replayed = send(headers, "POST", body, "Thief")
  log("Thief", "REPLAY_OLD_REQUEST", signed="6분 전")
  old = send(signed_headers(credential, "POST", body, datetime.now(UTC) - timedelta(minutes=6)), "POST", body, "Thief")
  return [original, tampered, replayed, old]


def scenario_stolen() -> list[int]:
  """탈취: 단기 자격증명도 만료 전에는 도둑이 쓸 수 있다. 권한 밖은 막힌다."""
  credential = new_credential(ttl=2)
  log("Thief", "COPY_CREDENTIAL", key=credential["access_key_id"], note="세 값을 모두 복사")
  before = send(signed_headers(credential), actor="Thief")
  forbidden = send(signed_headers(credential, "DELETE"), "DELETE", actor="Thief")
  time.sleep(2.5)
  log("Thief", "RETRY_AFTER_EXPIRY")
  return [before, forbidden, send(signed_headers(credential), actor="Thief")]


def scenario_github_app() -> list[int]:
  """GitHub App: 개인 키로 짧은 JWT를 만들고 저장소 범위가 좁은 token으로 바꾼다."""
  private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
  sts.APP_PUBLIC_KEYS["12345"] = private_key.public_key()
  now = int(time.time())
  app_jwt = jwt.encode({"iss": "12345", "iat": now - 60, "exp": now + 540}, private_key, algorithm="RS256")
  log("Client", "SIGN_APP_JWT", app="12345", note="개인 키는 전송하지 않음")
  _, issued = call("POST", f"{STS_URL}/installation-token", {"repositories": ["shop-chart"]}, {"Authorization": f"Bearer {app_jwt}"})
  statuses = []
  for repo in ("shop-chart", "payroll"):
    status, body = call("GET", f"{API_URL}/repos/{repo}", headers={"Authorization": f"Bearer {issued['token']}"})
    result(status, body)
    statuses.append(status)
  return statuses


def scenario_oauth() -> list[int]:
  """OAuth: code를 가로채도 verifier가 없으면 못 쓰고, refresh token 재사용은 감지된다."""
  verifier = secrets.token_urlsafe(32)
  request = {"user": "akbun", "code_challenge": pkce_challenge(verifier)}
  stolen_code = call("POST", f"{IDP_URL}/authorize", request)[1]["code"]
  log("Thief", "USE_STOLEN_CODE", verifier="모름")
  responses = [call("POST", f"{IDP_URL}/token", {"grant_type": "authorization_code", "code": stolen_code, "code_verifier": "guess"})]
  code = call("POST", f"{IDP_URL}/authorize", request)[1]["code"]
  log("Client", "REDEEM_CODE", code=mask(code), verifier=mask(verifier))
  responses.append(call("POST", f"{IDP_URL}/token", {"grant_type": "authorization_code", "code": code, "code_verifier": verifier}))
  first = {"grant_type": "refresh_token", "refresh_token": responses[-1][1]["refresh_token"]}
  responses.append(call("POST", f"{IDP_URL}/token", first))
  second = {"grant_type": "refresh_token", "refresh_token": responses[-1][1]["refresh_token"]}
  log("Thief", "REUSE_OLD_REFRESH", token=mask(first["refresh_token"]))
  responses.append(call("POST", f"{IDP_URL}/token", first))
  log("Client", "REFRESH_AGAIN", token=mask(second["refresh_token"]))
  responses.append(call("POST", f"{IDP_URL}/token", second))
  return [status for status, _ in responses]


SCENARIOS: dict[str, tuple[Callable[[], list[int]], list[int]]] = {
  "static": (scenario_static, [200, 200]),
  "exchange": (scenario_exchange, [200, 403]),
  "trust": (scenario_trust, [403, 400]),
  "sigv4": (scenario_sigv4, [200, 403, 200, 403]),
  "stolen": (scenario_stolen, [200, 403, 403]),
  "github-app": (scenario_github_app, [200, 404]),
  "oauth": (scenario_oauth, [400, 200, 200, 400, 400]),
}


def main() -> int:
  """고른 시나리오를 실행하고 기대한 상태 코드와 비교한다."""
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("scenario", choices=[*SCENARIOS, "all"])
  chosen = parser.parse_args().scenario
  for handler, url in ((IdpHandler, IDP_URL), (StsHandler, STS_URL), (ApiHandler, API_URL)):
    serve(handler, url)
  failed = 0
  for name in SCENARIOS if chosen == "all" else [chosen]:
    run, expected = SCENARIOS[name]
    print(f"\n=== {name}: {run.__doc__}")
    actual = run()
    failed += actual != expected
    print(f"=== {name}: {'기대한 결과' if actual == expected else '기대와 다름'} 받은 상태={actual} 기대={expected}")
  return min(failed, 1)


if __name__ == "__main__":
  raise SystemExit(main())
