"""engine.js가 남긴 연산 기록을 실제 vLLM KVCacheManager에 재생해 block 단위로 대조한다.

GPU와 모델 없이 KV cache의 bookkeeping만 구동한다. 대조 항목은 두 가지다.

- prefix cache 조회가 돌려주는 hit token 수
- 할당이 끝난 뒤 요청이 가진 block id 목록(순서 포함)
"""

from __future__ import annotations

import json
import sys

import torch
from vllm.sampling_params import SamplingParams
from vllm.utils.hashing import sha256
from vllm.v1.core.kv_cache_manager import KVCacheManager
from vllm.v1.core.kv_cache_utils import get_request_block_hasher, init_none_hash
from vllm.v1.core.single_type_kv_cache_manager import FullAttentionManager
from vllm.v1.kv_cache_interface import AttentionSpec, KVCacheConfig, KVCacheGroup
from vllm.v1.request import Request


def make_manager(num_blocks: int, block_size: int) -> KVCacheManager:
  """full attention group 하나만 가진 KVCacheManager를 만든다.

  num_blocks는 쓸 수 있는 block 수다. vLLM이 0번 block을 null block으로
  떼어 두므로 pool에는 하나 더 준다.
  """
  spec = AttentionSpec(block_size=block_size, num_kv_heads=1, head_size=1, dtype=torch.float32)
  group = KVCacheGroup(
    kv_cache_specs={"layer": spec},
    manager_config=FullAttentionManager.config(),
    block_size=block_size,
  )
  config = KVCacheConfig(num_blocks=num_blocks + 1, kv_cache_tensors=[], kv_cache_groups=[group])
  return KVCacheManager(
    config,
    max_model_len=1_000_000,
    scheduler_block_size=block_size,
    hash_block_size=block_size,
    enable_caching=True,
  )


class Replayer:
  """engine.js의 연산 기록을 KVCacheManager에 순서대로 적용하고 결과를 대조한다."""

  def __init__(self, trace: dict) -> None:
    block_size = trace["blockSize"]
    init_none_hash(sha256)
    self.hasher = get_request_block_hasher(block_size, sha256)
    self.manager = make_manager(trace["numBlocks"], block_size)
    self.requests: dict[str, Request] = {}
    self.checked = {"lookup": 0, "alloc": 0, "refused": 0, "hit_tokens": 0}

  def add(self, op: dict) -> None:
    """요청을 만든다. block hash는 vLLM의 hasher가 계산한다."""
    self.requests[op["id"]] = Request(
      request_id=op["id"],
      prompt_token_ids=op["tokens"],
      sampling_params=SamplingParams(max_tokens=4096),
      pooling_params=None,
      cache_salt=op["salt"] or None,
      block_hasher=self.hasher,
    )

  def lookup(self, request: Request, op: dict) -> object:
    """WAITING 요청의 첫 스케줄에서 prefix cache를 조회하고 hit token 수를 대조한다."""
    hit_blocks, hit_tokens, _ = self.manager.get_computed_blocks(request)
    self.checked["lookup"] += 1
    self.checked["hit_tokens"] += hit_tokens
    if hit_tokens != op["hitTokens"]:
      raise AssertionError(f"{op['id']}: hit {hit_tokens} != engine {op['hitTokens']}")
    return hit_blocks

  def alloc(self, op: dict) -> None:
    """block을 할당하고, 요청이 가진 block id 목록을 engine과 대조한다."""
    request = self.requests[op["id"]]
    first_schedule = request.num_computed_tokens == 0
    hit_blocks = self.lookup(request, op) if first_schedule else None
    new_blocks = self.manager.allocate_slots(
      request,
      op["numNew"],
      num_new_computed_tokens=op["hitTokens"],
      new_computed_blocks=hit_blocks,
    )
    if (new_blocks is None) != (op["expect"] is None):
      raise AssertionError(f"{op['id']}: 할당 성공 여부가 engine과 다르다")
    if new_blocks is None:
      self.checked["refused"] += 1
      return
    actual = list(self.manager.get_block_ids(request.request_id)[0])
    if actual != op["expect"]:
      raise AssertionError(f"{op['id']}: {actual} != engine {op['expect']}")
    request.num_computed_tokens += op["hitTokens"] + op["numNew"]
    self.checked["alloc"] += 1

  def apply(self, op: dict) -> None:
    """연산 하나를 종류에 맞는 KVCacheManager 호출로 옮긴다."""
    kind = op["op"]
    if kind == "add":
      self.add(op)
    elif kind == "alloc":
      self.alloc(op)
    elif kind == "append":
      self.requests[op["id"]].append_output_token_ids(op["token"])
    elif kind == "free":
      self.manager.free(self.requests[op["id"]])
    elif kind == "reset":
      self.requests[op["id"]].num_computed_tokens = 0
    else:
      raise ValueError(kind)


def main() -> None:
  """인자로 받은 trace 파일을 차례로 재생하고 대조한 횟수를 출력한다."""
  for path in sys.argv[1:]:
    with open(path) as f:
      trace = json.load(f)
    replayer = Replayer(trace)
    for op in trace["ops"]:
      replayer.apply(op)
    c = replayer.checked
    print(
      f"OK {trace['scenario']:<14} blocks={trace['numBlocks']:<4} "
      f"block_size={trace['blockSize']:<3} lookup={c['lookup']} "
      f"alloc={c['alloc']} refused={c['refused']}"
    )


if __name__ == "__main__":
  main()
