"""실습의 세 서버와 클라이언트가 함께 쓰는 로그와 HTTP 도구."""

import json
import threading
import urllib.error
import urllib.request
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

IDP_URL = "http://127.0.0.1:9101"
STS_URL = "http://127.0.0.1:9102"
API_URL = "http://127.0.0.1:9103"

LOG_LOCK = threading.Lock()


class DeniedError(Exception):
  """서버가 요청을 거절할 때 쓰는 예외. code는 클라이언트에 그대로 전달한다."""

  def __init__(self, status: int, code: str, reason: str) -> None:
    """HTTP 상태, 오류 코드, 사람이 읽을 이유를 받는다."""
    super().__init__(reason)
    self.status = status
    self.code = code
    self.reason = reason


def log(actor: str, event: str, **fields: Any) -> None:
  """행위자, 사건, 세부 값을 한 줄로 출력한다."""
  detail = " ".join(f"{key}={value}" for key, value in fields.items())
  with LOG_LOCK:
    print(f"{datetime.now(UTC):%H:%M:%S} [{actor:<6}] {event:<22} {detail}".rstrip(), flush=True)


def mask(secret: str) -> str:
  """비밀값의 앞 8글자만 남긴다."""
  return f"{secret[:8]}..."


class JsonHandler(BaseHTTPRequestHandler):
  """경로별 함수를 호출하고 결과를 JSON으로 돌려주는 핸들러."""

  actor = ""
  routes: dict[tuple[str, str], Any] = {}

  def handle_any(self) -> None:
    """요청을 routes에서 찾아 실행한다."""
    body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
    path = self.path.split("?")[0]
    try:
      route = self.routes.get((self.command, path))
      if route is None:
        raise DeniedError(404, "NotFound", path)
      self.reply(200, route(self, body))
    except DeniedError as error:
      log(self.actor, "DENY", code=error.code, reason=f'"{error.reason}"')
      self.reply(error.status, {"error": error.code, "reason": error.reason})

  do_GET = do_POST = do_DELETE = handle_any  # noqa: N815

  def reply(self, status: int, payload: Any) -> None:
    """JSON 응답을 보낸다."""
    data = json.dumps(payload).encode()
    self.send_response(status)
    self.send_header("Content-Type", "application/json")
    self.send_header("Content-Length", str(len(data)))
    self.end_headers()
    self.wfile.write(data)

  def log_message(self, format: str, *args: Any) -> None:
    """기본 접근 로그를 끈다. 실습 로그는 log()가 남긴다."""


def serve(handler: type[JsonHandler], url: str) -> ThreadingHTTPServer:
  """핸들러를 url의 포트에 백그라운드로 띄운다."""
  server = ThreadingHTTPServer(("127.0.0.1", int(url.rsplit(":", 1)[1])), handler)
  threading.Thread(target=server.serve_forever, daemon=True).start()
  return server


def call(method: str, url: str, body: Any = None, headers: dict[str, str] | None = None) -> tuple[int, dict]:
  """JSON 요청을 보내고 상태 코드와 본문을 돌려준다. body가 bytes면 그대로 보낸다."""
  data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
  request = urllib.request.Request(url, data=data, method=method, headers=headers or {})
  try:
    with urllib.request.urlopen(request) as response:
      return response.status, json.load(response)
  except urllib.error.HTTPError as error:
    return error.code, json.load(error)
