"""LiteLLM과 Ollama 사이에서 요청을 그대로 중계하며 provider가 받은 내용을 기록한다."""

import json
import os
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

UPSTREAM = os.environ.get("UPSTREAM", "http://localhost:11434")
NAME = os.environ.get("NAME", "a")
LOCK = threading.Lock()
LAST = {"chat": b"{}"}  # 마지막 chat 요청 원문. 압축 뒤에 무엇이 남았는지 확인할 때 쓴다
RECORDS: list[dict] = []  # ponytail: 무제한 메모리 기록. 실습 밖에서 쓰려면 길이를 제한한다


def describe(path: str, request: bytes, response: bytes, seconds: float) -> dict:
  """요청과 응답 본문에서 관측할 값만 뽑는다."""
  sent, received = json.loads(request or b"{}"), json.loads(response or b"{}")
  return {
    "upstream": NAME,
    "path": path,
    "messages": len(sent.get("messages", [])),
    "roles": [m["role"] for m in sent.get("messages", [])],
    "last_user": next((m["content"] for m in reversed(sent.get("messages", [])) if m["role"] == "user"), ""),
    "request_bytes": len(request),
    "prompt_tokens": received.get("prompt_eval_count", 0),
    "cached_tokens": received.get("prompt_eval_cached_count", 0),
    "prompt_eval_ms": received.get("prompt_eval_duration", 0) / 1e6,
    "wall_ms": seconds * 1000,
  }


def render_metrics(records: list[dict]) -> str:
  """기록을 Prometheus counter 텍스트로 바꾼다."""
  lines = []
  for metric in ("requests", "messages", "request_bytes", "prompt_tokens", "cached_tokens", "prompt_eval_ms"):
    lines.append(f"# TYPE tap_{metric}_total counter")
    for path in ("/api/chat", "/api/embed"):
      total = sum(r.get(metric, 1) for r in records if r["path"] == path)
      lines.append(f'tap_{metric}_total{{upstream="{NAME}",path="{path}"}} {total}')
  return "\n".join(lines) + "\n"


class Tap(BaseHTTPRequestHandler):
  """중계와 조회를 한 포트에서 처리한다."""

  def do_GET(self) -> None:  # noqa: N802
    """/records는 전체 기록, /last는 마지막 요청 원문, /metrics는 누적값을 돌려준다."""
    with LOCK:
      records = list(RECORDS)
    if self.path == "/records":
      self.reply(200, json.dumps(records).encode(), "application/json")
    elif self.path == "/last":
      self.reply(200, LAST["chat"], "application/json")
    elif self.path == "/metrics":
      self.reply(200, render_metrics(records).encode(), "text/plain; version=0.0.4")
    else:
      self.reply(*self.forward(None))

  def do_POST(self) -> None:  # noqa: N802
    """Ollama로 중계하고 성공한 응답을 기록한다."""
    body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
    started = time.perf_counter()
    status, payload, content_type = self.forward(body)
    if status == 200 and self.path in ("/api/chat", "/api/embed"):
      record = describe(self.path, body, payload, time.perf_counter() - started)
      with LOCK:
        RECORDS.append(record)
        if self.path == "/api/chat":
          LAST["chat"] = body
    self.reply(status, payload, content_type)

  def forward(self, body: bytes | None) -> tuple[int, bytes, str]:
    """본문을 바꾸지 않고 upstream에 보낸다."""
    request = urllib.request.Request(UPSTREAM + self.path, data=body, headers={"Content-Type": "application/json"})
    try:
      with urllib.request.urlopen(request, timeout=300) as response:
        return response.status, response.read(), response.headers.get("Content-Type", "application/json")
    except urllib.error.HTTPError as error:
      return error.code, error.read(), "application/json"

  def reply(self, status: int, payload: bytes, content_type: str) -> None:
    """응답 하나를 쓴다."""
    self.send_response(status)
    self.send_header("Content-Type", content_type)
    self.send_header("Content-Length", str(len(payload)))
    self.end_headers()
    self.wfile.write(payload)

  def log_message(self, *_: object) -> None:
    """접근 로그는 /records와 겹치므로 끈다."""


if __name__ == "__main__":
  ThreadingHTTPServer(("", 8080), Tap).serve_forever()
