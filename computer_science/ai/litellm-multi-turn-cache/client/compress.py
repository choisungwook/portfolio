"""tool 결과가 쌓이는 세션을 압축 위치만 바꿔 가며 보내고 provider가 받은 내용을 비교한다. 표준 라이브러리만 쓴다."""

import json
import random
import sys
import time
import urllib.request
import uuid

from run import NO_CACHE, POLICY, ROOT, TAPS, post

HEADROOM = "http://localhost:8787"
HEADERS = {"Content-Type": "application/json", "Authorization": "Bearer sk-headroom-local"}
ROWS = 25
TOOL = {
  "type": "function",
  "function": {
    "name": "list_orders",
    "description": "하루치 주문 목록을 조회한다",
    "parameters": {"type": "object", "properties": {"day": {"type": "string"}}, "required": ["day"]},
  },
}


def orders(day: int) -> list[dict]:
  """하루치 주문이다. 한 건만 상태가 damaged이고 나머지는 평범한 행이다."""
  rng = random.Random(day)
  return [
    {
      "order_id": f"D{day}-{i:03}",
      "status": "damaged" if i == 13 else "delivered",
      "city": rng.choice(["서울", "부산", "대구", "제주"]),
      "tracking": str(rng.randrange(10**9, 10**10)),
      "amount": rng.randrange(8, 60) * 1000,
    }
    for i in range(ROWS)
  ]


def call_headroom(messages: list[dict], **config: str) -> dict:
  """Headroom의 /v1/compress를 부른다."""
  data = json.dumps({"messages": messages, "model": "gpt-4o", "config": config}).encode()
  request = urllib.request.Request(HEADROOM + "/v1/compress", data=data, headers=HEADERS)
  with urllib.request.urlopen(request, timeout=60) as response:
    return json.load(response)


def compress(messages: list[dict]) -> tuple[list[dict], float]:
  """클라이언트 쪽에서 압축한다. 압축한 메시지와 걸린 시간을 돌려준다."""
  started = time.perf_counter()
  return call_headroom(messages)["messages"], (time.perf_counter() - started) * 1000


def exchange(turn: int, content: str) -> list[dict]:
  """assistant의 tool 호출과 그 결과 한 쌍이다."""
  call = {"id": f"call_{turn}", "type": "function", "function": {"name": "list_orders", "arguments": json.dumps({"day": str(turn)})}}
  return [{"role": "assistant", "content": "", "tool_calls": [call]}, {"role": "tool", "tool_call_id": call["id"], "content": content}]


def probe() -> None:
  """모델 없이 Headroom만 불러 손실 여부와 세션 모드의 prefix 유지를 확인한다."""
  day = [order for turn in range(1, 17) for order in orders(turn)]
  log = "\n".join(f"2026-12-16T09:{i // 60:02}:{i % 60:02}Z {'ERROR' if i == 200 else 'INFO'} api request {i * 7919} completed" for i in range(400))
  for name, content in (("json 400행", json.dumps(day, ensure_ascii=False)), ("log 400줄", log)):
    for mode in ({}, {"mode": "ccr"}):
      reply = call_headroom([{"role": "user", "content": "q"}, *exchange(1, content)], **mode)
      after = reply["messages"][-1]["content"]
      kept = sum(order["tracking"] in after for order in day) if name.startswith("json") else sum(line in after for line in log.split("\n"))
      print(f"{name} {mode or '기본'}: {reply['tokens_before']} -> {reply['tokens_after']} token, 남은 행 {kept}, hash {reply['ccr_hashes']}")
  session_id, history, before = uuid.uuid4().hex, [], []
  for turn in range(1, 5):
    history += [{"role": "user", "content": f"질문 {turn}"}, *exchange(turn, json.dumps(orders(turn), ensure_ascii=False))]
    after = call_headroom(history, session_id=session_id)["messages"]
    print(f"session_id {turn}턴: 앞 턴이 보낸 부분이 그대로인가 {after[: len(before)] == before}")
    before = after
    history.append({"role": "assistant", "content": f"답 {turn}"})


def last_request() -> dict:
  """tap이 기록한 마지막 chat 요청 원문이다."""
  with urllib.request.urlopen(TAPS[0] + "/last", timeout=10) as response:
    return json.load(response)


def session(label: str, client: str = "", guardrail: str = "", model: str = "chat") -> list[dict]:
  """주문을 5일치 조회하며 묻고, 마지막 턴은 조회 없이 1일차의 평범한 행을 다시 묻는다.

  client가 "each-turn"이면 매 턴 history 전체를, "once"면 새 tool 결과만 받은 직후 한 번 압축한다.
  답은 모델 출력 대신 정답으로 history에 쌓아 모든 조건이 같은 대화를 보내게 한다.
  """
  history = [{"role": "system", "content": f"[상담 {uuid.uuid4()}]\n{POLICY}"}]
  rows = []
  for turn in range(1, 7):
    recall = turn == 6
    target = orders(1)[7] if recall else orders(turn)[13]
    ask = f"1일차 주문 {target['order_id']}의" if recall else f"{turn}일차 주문 중 status가 damaged인 주문의"
    question = f"{ask} tracking 번호만 답하세요."
    history.append({"role": "user", "content": question})
    spent = 0.0
    if not recall:
      pair = exchange(turn, json.dumps(orders(turn), ensure_ascii=False))
      if client == "once":
        pair, spent = compress(pair)
      history += pair
    sent = history
    if client == "each-turn":
      sent, spent = compress(history)
    body = {"model": model, "max_tokens": 60, "temperature": 0, "messages": sent, "tools": [TOOL], **NO_CACHE}
    payload, row = post("/v1/chat/completions", body | ({"guardrails": [guardrail]} if guardrail else {}), str(uuid.uuid4()))
    raw = last_request() if row["provider"] else {"messages": []}
    answer = payload["choices"][0]["message"]["content"] or ""
    rows.append(
      {
        "run": label,
        "turn": turn,
        "compress_ms": round(spent, 1),
        "answer": answer,
        "correct": target["tracking"] in answer,
        "fact_reached_provider": target["tracking"] in json.dumps(raw["messages"]) if row["provider"] else None,
        "tool_chars": [len(m["content"]) for m in raw["messages"] if m["role"] == "tool"],
        "tools": [t["function"]["name"] for t in raw.get("tools", [])],
        "usage": payload["usage"],
        **row,
      }
    )
    show(rows[-1])
    history.append({"role": "assistant", "content": target["tracking"]})
  return rows


def show(row: dict) -> None:
  """한 턴의 측정값을 한 줄로 출력한다."""
  prompt, cached, rest = tokens(row)
  spent = f"eval={row['provider']['prompt_eval_ms']:>6.0f}ms" if row["provider"] else f"cost=${float(row['cost_usd'] or 0):.5f}"
  fact = f"fact={'O' if row['fact_reached_provider'] else 'X'} " if row["provider"] else ""
  answer = f"answer={'O' if row['correct'] else 'X'}"
  print(f"{row['run']:<15} t{row['turn']} prompt={prompt:>5} cached={cached:>5} new={rest:>5} {spent} | {fact}{answer} | tool chars={row['tool_chars']}")


def tokens(row: dict) -> tuple[int, int, int]:
  """prompt token, 그중 캐시에서 읽은 token, 새로 계산한 token이다."""
  seen, usage = row["provider"], row["usage"]
  prompt = seen["prompt_tokens"] if seen else usage["prompt_tokens"]
  cached = seen["cached_tokens"] if seen else usage.get("cache_read_input_tokens") or 0
  return prompt, cached, prompt - cached


RUNS = {
  "none": {},
  "client-each": {"client": "each-turn"},
  "client-once": {"client": "once"},
  "gateway": {"guardrail": "headroom"},
  "gateway-no-ccr": {"guardrail": "headroom-no-ccr"},
  "both": {"client": "once", "guardrail": "headroom"},
}

if __name__ == "__main__":
  if sys.argv[1:] == ["probe"]:
    sys.exit(probe())
  bedrock = sys.argv[1:] == ["bedrock"]
  runs = {name: RUNS[name] for name in ("none", "client-once", "gateway", "both")} if bedrock else RUNS
  results = [row for name, options in runs.items() for row in session(name, **options, model="sonnet-cached" if bedrock else "chat")]
  for name in runs:
    rows = [row for row in results if row["run"] == name]
    prompt, cached, rest = (sum(column) for column in zip(*map(tokens, rows), strict=True))
    spent = f"${sum(float(r['cost_usd'] or 0) for r in rows):.4f}" if bedrock else f"{sum(r['provider']['prompt_eval_ms'] for r in rows):,.0f}ms"
    print(f"{name:<15} 합계 prompt={prompt} cached={cached} new={rest} {spent}")
  target = ROOT.parent / "results" / f"compress{'-bedrock' if bedrock else ''}.json"
  target.write_text(json.dumps(results, ensure_ascii=False, indent=1) + "\n")
