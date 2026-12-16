"""멀티턴 대화를 보내고 LiteLLM과 provider가 각각 무엇을 받았는지 비교한다. 표준 라이브러리만 쓴다."""

import json
import math
import sys
import time
import urllib.request
import uuid
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GATEWAY = "http://localhost:4030"
TAPS = ("http://localhost:11501", "http://localhost:11502")
POLICY = (ROOT / "system_prompt.txt").read_text()
NO_CACHE = {"cache": {"no-cache": True, "no-store": True}}
QUESTIONS = [
  "배송비가 얼마예요?",
  "제주로 보내면 추가 요금이 있나요?",
  "그럼 언제 도착해요?",
  "받은 책이 파본이면 어떻게 하나요?",
  "카드로 결제했는데 환불은 며칠 걸려요?",
  "포인트로 낸 금액은요?",
  "숲 등급이면 배송비가 달라지나요?",
  "비닐을 뜯은 만화책도 반품되나요?",
]
Trim = Callable[[list[dict]], list[dict]]


def get_json(url: str) -> list[dict]:
  """JSON 배열을 읽는다."""
  with urllib.request.urlopen(url, timeout=10) as response:
    return json.load(response)


def post(path: str, body: dict, session: str) -> tuple[dict, dict]:
  """LiteLLM에 요청 하나를 보내고 응답 본문과 측정값을 돌려준다."""
  data = json.dumps(body).encode()
  headers = {"Content-Type": "application/json", "Authorization": "Bearer sk-local", "x-litellm-session-id": session}
  counts = [len(get_json(url + "/records")) for url in TAPS]
  started = time.perf_counter()
  with urllib.request.urlopen(urllib.request.Request(GATEWAY + path, data=data, headers=headers), timeout=300) as response:
    payload, reply_headers = json.load(response), response.headers
  latency = round((time.perf_counter() - started) * 1000)
  # 요청을 하나씩 보내므로 늘어난 기록은 방금 보낸 요청이 만든 것이다
  added = [r for url, count in zip(TAPS, counts, strict=True) for r in get_json(url + "/records")[count:]]
  provider = next((r for r in added if r["path"] == "/api/chat"), None)
  return payload, {
    "client_messages": len(body.get("messages", [])) or 1,
    "client_bytes": len(data),
    "latency_ms": latency,
    "similarity": reply_headers.get("x-litellm-semantic-similarity"),
    "cost_usd": reply_headers.get("x-litellm-response-cost"),
    "provider": provider,
  }


def chat(model: str, messages: list[dict], session: str, extra: dict) -> tuple[str, dict]:
  """chat completion 한 턴을 보낸다."""
  body = {"model": model, "max_tokens": 120, "temperature": 0, "messages": messages, **extra}
  payload, row = post("/v1/chat/completions", body, session)
  return payload["choices"][0]["message"]["content"] or "", {**row, "usage": payload["usage"]}


def converse(label: str, model: str, extra: dict, questions: list[str] = QUESTIONS, trim: Trim = list, system: str = "") -> list[dict]:
  """클라이언트가 history를 쌓아 매 턴 다시 보내는 일반적인 멀티턴 세션이다."""
  session = str(uuid.uuid4())
  history = [{"role": "system", "content": system or f"[상담 {session}]\n{POLICY}"}]
  rows = []
  for turn, question in enumerate(questions, 1):
    history.append({"role": "user", "content": question})
    answer, row = chat(model, trim(history), session, extra)
    history.append({"role": "assistant", "content": answer})
    rows.append({"run": label, "turn": turn, "question": question, "answer": answer, **row})
    show(rows[-1])
  return rows


def show(row: dict) -> None:
  """한 턴의 측정값을 한 줄로 출력한다."""
  seen, usage = row["provider"], row.get("usage", {})
  if seen:
    tokens = f"prompt={seen['prompt_tokens']:>4} cached={seen['cached_tokens']:>4} eval={seen['prompt_eval_ms']:>6.0f}ms"
    where = f"provider[{seen['upstream']}] msgs={seen['messages']:>2} {tokens}"
  elif row["run"].startswith("sonnet"):
    read, write = usage.get("cache_read_input_tokens") or 0, usage.get("cache_creation_input_tokens") or 0
    where = f"bedrock prompt={usage['prompt_tokens']:>4} read={read:>4} write={write:>4} cost=${float(row['cost_usd'] or 0):.6f}"
  else:
    where = "provider 호출 없음 (LiteLLM cache HIT)"
  similarity = f" sim={float(row['similarity']):.3f}" if row["similarity"] else ""
  print(f"{row['run']:<16} t{row['turn']} client msgs={row['client_messages']:>2} {row['client_bytes']:>5}B | {where} | {row['latency_ms']:>6}ms{similarity}")


def exact() -> list[dict]:
  """대화를 한 번 진행한 뒤 같은 요청 8개를 그대로 다시 보낸다."""
  system = f"[상담 {uuid.uuid4()}]\n{POLICY}"
  rows = converse("first", "chat", {}, system=system)
  return rows + replay(system, rows)


def replay(system: str, recorded: list[dict]) -> list[dict]:
  """기록된 질문과 답으로 history를 만들어 앞 대화와 똑같은 요청을 보낸다."""
  session, history, rows = str(uuid.uuid4()), [{"role": "system", "content": system}], []
  for old in recorded:
    history.append({"role": "user", "content": old["question"]})
    answer, row = chat("chat", history, session, {})
    history.append({"role": "assistant", "content": old["answer"]})
    rows.append({**old, "run": "replay", "answer": answer, **row})
    show(rows[-1])
  return rows


def semantic() -> list[dict]:
  """한 세션을 끝까지 보낸 뒤, 첫 질문의 표현만 바꾼 세션과 첫 질문이 무관한 세션을 보낸다."""
  scope = {"user": str(uuid.uuid4())}  # 캐시 키에 들어가므로 앞 실행의 결과와 섞이지 않는다
  rows = converse("session-A", "chat", scope, system=POLICY)
  rows += converse("session-B", "chat", scope, ["배송비는 얼마인가요?", *QUESTIONS[1:4]], system=POLICY)
  return rows + converse("session-C", "chat", scope, [QUESTIONS[7]], system=POLICY)


def similarity() -> list[dict]:
  """질문만 임베딩할 때와 LiteLLM처럼 system까지 이어 붙여 임베딩할 때의 유사도를 비교한다."""
  pairs = [("같은 뜻", "배송비는 얼마인가요?"), ("같은 뜻", "택배비 얼마 내야 해요?"), ("다른 뜻", QUESTIONS[7]), ("다른 뜻", QUESTIONS[4])]
  rows = []
  for scope, prefix_text in (("question-only", ""), ("with-system", POLICY)):
    texts = [prefix_text + text for text in (QUESTIONS[0], *(text for _, text in pairs))]
    payload, _ = post("/v1/embeddings", {"model": "embed", "input": texts, **NO_CACHE}, str(uuid.uuid4()))
    base, *others = [item["embedding"] for item in payload["data"]]
    for (relation, text), vector in zip(pairs, others, strict=True):
      rows.append({"run": scope, "relation": relation, "question": text, "similarity": cosine(base, vector)})
      print(f"{scope:<14} {relation} {rows[-1]['similarity']:.3f} {text}")
  return rows


def cosine(left: list[float], right: list[float]) -> float:
  """두 벡터의 코사인 유사도다."""
  return sum(a * b for a, b in zip(left, right, strict=True)) / (math.hypot(*left) * math.hypot(*right))


def prefix() -> list[dict]:
  """history를 다루는 방식 세 가지가 provider의 prefix cache에 주는 영향을 비교한다."""

  def stamped(history: list[dict]) -> list[dict]:
    return [{"role": "system", "content": f"[현재 시각 {time.time_ns()}]\n{history[0]['content']}"}, *history[1:]]

  def window(history: list[dict]) -> list[dict]:
    return [history[0], *history[1:][-5:]]

  return (
    converse("append-only", "chat", NO_CACHE)
    + converse("timestamp-first", "chat", NO_CACHE, trim=stamped)
    + converse("sliding-window", "chat", NO_CACHE, trim=window)
  )


def loadbalance() -> list[dict]:
  """배포가 둘인 모델로 한 세션을 보낸다. affinity.yaml로 띄웠을 때와 비교한다."""
  return converse("load-balanced", "chat-lb", NO_CACHE)


def responses() -> list[dict]:
  """Responses API로 새 질문만 보내고 대화 복원은 LiteLLM에 맡긴다."""
  session, previous, rows = str(uuid.uuid4()), None, []
  for turn, question in enumerate(QUESTIONS, 1):
    body = {"model": "chat", "input": question, "temperature": 0, "max_output_tokens": 120, **NO_CACHE}
    body |= {"previous_response_id": previous} if previous else {"instructions": f"[상담 {session}]\n{POLICY}"}
    payload, row = post("/v1/responses", body, session)
    previous = payload["id"]
    answer = "".join(part["text"] for item in payload["output"] for part in item.get("content") or [])
    rows.append({"run": "responses", "turn": turn, "question": question, "answer": answer, **row})
    show(rows[-1])
  return rows


def bedrock() -> list[dict]:
  """cachePoint가 없을 때와 LiteLLM이 넣어 줄 때를 비교한다."""
  return converse("sonnet", "sonnet", NO_CACHE) + converse("sonnet-cached", "sonnet-cached", NO_CACHE)


SCENARIOS = {f.__name__: f for f in (exact, semantic, similarity, prefix, loadbalance, responses, bedrock)}

if __name__ == "__main__":
  name = sys.argv[1] if len(sys.argv) > 1 else ""
  if name not in SCENARIOS:
    sys.exit(f"사용법: python3 client/run.py <{'|'.join(SCENARIOS)}> [결과 파일 이름]")
  target = ROOT.parent / "results" / f"{sys.argv[2] if len(sys.argv) > 2 else name}.json"
  target.write_text(json.dumps(SCENARIOS[name](), ensure_ascii=False, indent=1) + "\n")
  print(f"saved {target.relative_to(ROOT.parent)}")
