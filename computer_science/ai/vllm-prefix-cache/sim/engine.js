// vLLM v1 KV cache block pool과 scheduler의 prefix cache 동작을 옮긴 모델.
// 브라우저(<script src>)와 node(require) 양쪽에서 같은 파일을 쓴다.
// 기준 소스: vllm 0.35.0 vllm/v1/core/{block_pool,kv_cache_manager,single_type_kv_cache_manager}.py
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PrefixCacheSim = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // ---------- 결정적 난수와 token 생성 ----------

  function strSeed(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 같은 key는 언제나 같은 token 열을 낸다. tokenizer 없이 "같은 글"을 표현하는 방법이다.
  function tokensFor(key, n) {
    const rnd = mulberry32(strSeed(key));
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = Math.floor(rnd() * 50000);
    return out;
  }

  // ---------- block hash ----------

  // vLLM: hash((parent_block_hash, token_ids, extra_keys)).
  // 부모 hash가 입력에 들어가므로 앞 block이 하나라도 다르면 뒤 hash가 전부 달라진다.
  function hashBlock(parent, tokens, start, end, extra) {
    let h1 = 0x811c9dc5;
    let h2 = 0x9747b28c;
    const mix = (v) => {
      h1 ^= v;
      h1 = Math.imul(h1, 0x01000193);
      h2 = Math.imul(h2 ^ (v + 0x9e3779b9), 0x85ebca6b);
      h2 ^= h2 >>> 13;
    };
    for (let i = 0; i < parent.length; i++) mix(parent.charCodeAt(i));
    mix(0xffff);
    for (let i = start; i < end; i++) {
      mix(tokens[i] & 0xffff);
      mix(tokens[i] >>> 16);
    }
    mix(0xfffe);
    for (let i = 0; i < extra.length; i++) mix(extra.charCodeAt(i));
    return (
      (h1 >>> 0).toString(16).padStart(8, "0") +
      (h2 >>> 0).toString(16).padStart(8, "0")
    );
  }

  const NONE_HASH = "none";

  // ---------- free block queue (doubly linked list) ----------

  class FreeQueue {
    constructor() {
      this.head = { id: -1 };
      this.tail = { id: -2 };
      this.head.next = this.tail;
      this.tail.prev = this.head;
      this.size = 0;
    }
    _link(prev, block, next) {
      prev.next = block;
      block.prev = prev;
      block.next = next;
      next.prev = block;
      block.inFree = true;
      this.size++;
    }
    append(block) {
      this._link(this.tail.prev, block, this.tail);
    }
    // 목록의 순서를 유지한 채 queue 맨 앞에 넣는다.
    prependN(blocks) {
      let prev = this.head;
      const first = this.head.next;
      for (const b of blocks) {
        this._link(prev, b, first);
        prev = b;
      }
    }
    remove(block) {
      block.prev.next = block.next;
      block.next.prev = block.prev;
      block.prev = block.next = null;
      block.inFree = false;
      this.size--;
    }
    popleft() {
      const b = this.head.next;
      if (b === this.tail) throw new Error("free queue is empty");
      this.remove(b);
      return b;
    }
    toArray() {
      const out = [];
      for (let b = this.head.next; b !== this.tail; b = b.next) out.push(b);
      return out;
    }
  }

  // ---------- engine ----------

  const DEFAULTS = {
    numBlocks: 192, // 쓸 수 있는 block 수. vLLM의 null block(0번)은 빼고 센다.
    blockSize: 16, // block 하나의 token 수. 화면에서 경계가 보이도록 16 (vLLM 0.35.0 기본값은 64)
    enableCaching: true, // --enable-prefix-caching (vLLM 기본값 true)
    maxNumSeqs: 16, // --max-num-seqs
    tokenBudget: 256, // --max-num-batched-tokens: 한 step에 계산하는 token 상한
    recordOps: false, // 실제 vLLM과 대조할 연산 기록을 남길지
  };

  class Engine {
    constructor(config) {
      this.cfg = Object.assign({}, DEFAULTS, config || {});
      const n = this.cfg.numBlocks;
      this.blocks = new Array(n + 1);
      this.free = new FreeQueue();
      for (let id = 1; id <= n; id++) {
        const b = { id, refCnt: 0, hash: null, tag: null, inFree: false };
        this.blocks[id] = b;
        this.free.append(b);
      }
      // hash -> 그 hash를 가진 block id들(등록 순). vLLM BlockHashToBlockMap과 같다.
      this.cached = new Map();
      this.waiting = [];
      this.running = [];
      this.finished = [];
      this.requests = new Map();
      this.step = 0;
      this.events = [];
      this.ops = [];
      this.stats = {
        queries: 0, // vllm:prefix_cache_queries 에 해당 (token)
        hits: 0, // vllm:prefix_cache_hits 에 해당 (token)
        prefillTokens: 0, // 실제로 계산한 prompt token
        decodeTokens: 0,
        evictions: 0, // hash를 가진 block이 재할당되며 cache에서 빠진 횟수
        preemptions: 0,
        arrived: 0,
        completed: 0,
        peakWaiting: 0,
        peakRunning: 0,
        waitingSum: 0,
      };
      this.history = [];
    }

    // ----- request -----

    addRequest(spec) {
      const req = {
        id: spec.id,
        tokens: spec.tokens.slice(),
        promptLen: spec.tokens.length,
        segs: spec.segs || [],
        salt: spec.salt || "",
        outputTokens: spec.outputTokens,
        maxOutput: spec.outputTokens.length,
        meta: spec.meta || {},
        blockHashes: [],
        blocks: [],
        numCachedBlocks: 0,
        numComputed: 0,
        numOutput: 0,
        state: "waiting",
        arrivalStep: this.step,
        firstScheduledStep: null,
        firstTokenStep: null,
        finishStep: null,
        cachedTokens: 0,
        hitBlocks: 0,
        numPreemptions: 0,
      };
      this._updateHashes(req);
      this.requests.set(req.id, req);
      this.waiting.push(req);
      this.stats.arrived++;
      // 생성 token이 나중에 섞이지 않도록 도착 시점의 prompt를 복사해 기록한다.
      this._op({
        op: "add",
        id: req.id,
        tokens: req.tokens.slice(),
        salt: req.salt,
      });
      this._ev({ type: "arrive", req: req.id });
      return req;
    }

    // token이 block 하나를 가득 채울 때마다 그 block의 hash를 이어 붙인다.
    _updateHashes(req) {
      const bs = this.cfg.blockSize;
      while ((req.blockHashes.length + 1) * bs <= req.tokens.length) {
        const i = req.blockHashes.length;
        const parent = i === 0 ? NONE_HASH : req.blockHashes[i - 1];
        // cache_salt는 첫 block의 extra key로만 들어간다. 뒤 block은 chain으로 따라 바뀐다.
        const extra = i === 0 && req.salt ? "cache_salt:" + req.salt : "";
        req.blockHashes.push(
          hashBlock(parent, req.tokens, i * bs, (i + 1) * bs, extra),
        );
      }
    }

    _segAt(req, tokenIdx) {
      for (const s of req.segs) {
        if (tokenIdx >= s.start && tokenIdx < s.end) return s;
      }
      return { kind: "output", family: req.meta.family || "" };
    }

    // ----- block pool -----

    _cacheGet(hash) {
      const ids = this.cached.get(hash);
      return ids ? this.blocks[ids[0]] : null;
    }

    _cacheInsert(hash, block) {
      const ids = this.cached.get(hash);
      if (ids) ids.push(block.id);
      else this.cached.set(hash, [block.id]);
      block.hash = hash;
    }

    _evictIfCached(block) {
      if (block.hash === null) return;
      const ids = this.cached.get(block.hash);
      const idx = ids.indexOf(block.id);
      ids.splice(idx, 1);
      if (ids.length === 0) this.cached.delete(block.hash);
      this._ev({ type: "evict", block: block.id, tag: block.tag });
      block.hash = null;
      this.stats.evictions++;
    }

    // BlockPool.get_new_blocks: free queue 앞에서 꺼내고, hash가 남아 있으면 그때 cache에서 지운다.
    _getNewBlocks(n) {
      const out = [];
      for (let i = 0; i < n; i++) {
        const b = this.free.popleft();
        this._evictIfCached(b);
        b.refCnt = 1;
        b.tag = null;
        out.push(b);
      }
      return out;
    }

    // BlockPool.touch: hit한 block의 참조 수를 올리고, free queue에 있었다면 꺼낸다.
    _touch(blocks) {
      for (const b of blocks) {
        if (b.refCnt === 0) this.free.remove(b);
        b.refCnt++;
      }
    }

    // KVCacheManager.free + BlockPool.free_blocks.
    // 뒤쪽 block부터 반납한다. hash가 없는 block은 queue 앞(바로 재사용),
    // hash가 있는 block은 queue 뒤(가장 늦게 evict)로 간다.
    _freeRequestBlocks(req) {
      const evictFirst = [];
      const evictLast = [];
      for (let i = req.blocks.length - 1; i >= 0; i--) {
        const b = req.blocks[i];
        b.refCnt--;
        if (b.refCnt === 0) {
          if (b.hash === null || !this.cfg.enableCaching) evictFirst.push(b);
          else evictLast.push(b);
        }
      }
      this.free.prependN(evictFirst);
      for (const b of evictLast) this.free.append(b);
      req.blocks = [];
      req.numCachedBlocks = 0;
      this._op({ op: "free", id: req.id });
    }

    // FullAttentionManager.find_longest_cache_hit.
    // 마지막 token은 logit을 얻으려면 다시 계산해야 하므로 numTokens - 1 까지만 hit로 인정한다.
    _findLongestCacheHit(req) {
      if (!this.cfg.enableCaching) return [];
      const maxBlocks = Math.floor((req.tokens.length - 1) / this.cfg.blockSize);
      const hit = [];
      for (let i = 0; i < maxBlocks && i < req.blockHashes.length; i++) {
        const b = this._cacheGet(req.blockHashes[i]);
        if (!b) break; // 하나가 빗나가면 chain 때문에 뒤도 전부 빗나간다
        hit.push(b);
      }
      return hit;
    }

    // KVCacheManager.allocate_slots. 자리가 모자라면 아무것도 바꾸지 않고 false.
    _allocateSlots(req, numNewTokens, hitBlocks) {
      const bs = this.cfg.blockSize;
      const numComputed = req.numComputed + hitBlocks.length * bs;
      const required = Math.ceil((numComputed + numNewTokens) / bs);
      const numNew = Math.max(
        required - req.blocks.length - hitBlocks.length,
        0,
      );
      // hit한 block 중 free queue에 있는 것은 꺼내 쓰면 free 수가 줄어든다.
      const evictableHits = hitBlocks.filter((b) => b.refCnt === 0).length;
      if (numNew + evictableHits > this.free.size) {
        this._op({
          op: "alloc",
          id: req.id,
          numNew: numNewTokens,
          hitTokens: hitBlocks.length * bs,
          expect: null,
        });
        return false;
      }
      if (hitBlocks.length) {
        this._touch(hitBlocks);
        for (const b of hitBlocks) req.blocks.push(b);
        req.numCachedBlocks = hitBlocks.length;
        this._ev({
          type: "hit",
          req: req.id,
          blocks: hitBlocks.map((b) => b.id),
        });
      }
      const fresh = this._getNewBlocks(numNew);
      for (const b of fresh) {
        const seg = this._segAt(req, req.blocks.length * bs);
        b.tag = { kind: seg.kind, family: seg.family, req: req.id };
        req.blocks.push(b);
      }
      if (fresh.length) {
        this._ev({
          type: "alloc",
          req: req.id,
          blocks: fresh.map((b) => b.id),
        });
      }
      // cache_blocks: 이번 step에 계산이 끝나 가득 찰 block에 hash를 등록한다.
      if (this.cfg.enableCaching) {
        const numTokensToCache = Math.min(
          numComputed + numNewTokens,
          req.tokens.length,
        );
        const numFull = Math.min(
          Math.floor(numTokensToCache / bs),
          req.blockHashes.length,
        );
        for (let i = req.numCachedBlocks; i < numFull; i++) {
          this._cacheInsert(req.blockHashes[i], req.blocks[i]);
        }
        if (numFull > req.numCachedBlocks) req.numCachedBlocks = numFull;
      }
      this._op({
        op: "alloc",
        id: req.id,
        numNew: numNewTokens,
        hitTokens: hitBlocks.length * bs,
        expect: req.blocks.map((b) => b.id),
      });
      return true;
    }

    // ----- scheduler step -----

    tick() {
      this.events = [];
      const bs = this.cfg.blockSize;
      let budget = this.cfg.tokenBudget;
      const scheduled = [];
      let preempted = false;
      let stepPrefill = 0;
      let stepDecode = 0;

      // 1) RUNNING 요청 먼저. 자리가 없으면 가장 늦게 들어온 요청을 preempt한다.
      let i = 0;
      while (i < this.running.length && budget > 0) {
        const req = this.running[i];
        const numNew = Math.min(req.tokens.length - req.numComputed, budget);
        let ok = this._allocateSlots(req, numNew, []);
        while (!ok) {
          const victim = this.running.pop();
          this._preempt(victim);
          preempted = true;
          const sIdx = scheduled.findIndex((s) => s.req === victim);
          if (sIdx >= 0) {
            budget += scheduled[sIdx].numNew;
            scheduled.splice(sIdx, 1);
          }
          if (victim === req) break;
          ok = this._allocateSlots(req, numNew, []);
        }
        if (!ok) break;
        scheduled.push({ req, numNew });
        budget -= numNew;
        i++;
      }

      // 2) WAITING 요청. 이번 step에 preempt가 있었으면 새로 받지 않는다.
      if (!preempted) {
        while (
          this.waiting.length &&
          budget > 0 &&
          this.running.length < this.cfg.maxNumSeqs
        ) {
          const req = this.waiting[0];
          const hit = this._findLongestCacheHit(req);
          const hitTokens = hit.length * bs;
          const remaining = req.tokens.length - hitTokens;
          // prompt 전체가 들어갈 자리가 있어야 받는다(chunked prefill 중간에 막히지 않게).
          const fullNeed =
            Math.ceil(req.tokens.length / bs) -
            hit.length +
            hit.filter((b) => b.refCnt === 0).length;
          if (fullNeed > this.free.size) break;
          const numNew = Math.min(remaining, budget);
          if (!this._allocateSlots(req, numNew, hit)) break;
          this.waiting.shift();
          this.running.push(req);
          req.state = "running";
          req.numComputed = hitTokens;
          req.hitBlocks = hit.length;
          if (req.numPreemptions === 0) {
            // preempt된 요청의 재조회는 vLLM도 별도로 집계한다.
            req.cachedTokens = hitTokens;
            req.firstScheduledStep = this.step;
            if (this.cfg.enableCaching) {
              this.stats.queries += req.tokens.length;
              this.stats.hits += hitTokens;
            }
          }
          scheduled.push({ req, numNew });
          budget -= numNew;
        }
      }

      // 3) forward pass: 예약한 token을 계산하고, 끝까지 계산한 요청은 token 하나를 낸다.
      for (const { req, numNew } of scheduled) {
        const prefillPart = Math.max(
          Math.min(req.promptLen - req.numComputed, numNew),
          0,
        );
        stepPrefill += prefillPart;
        stepDecode += numNew - prefillPart;
        req.numComputed += numNew;
        if (req.numComputed === req.tokens.length) {
          if (req.firstTokenStep === null) req.firstTokenStep = this.step;
          const tok = req.outputTokens[req.numOutput];
          req.numOutput++;
          req.tokens.push(tok);
          this._updateHashes(req);
          this._op({ op: "append", id: req.id, token: tok });
          if (req.numOutput >= req.maxOutput) this._finish(req);
        }
      }

      this.stats.prefillTokens += stepPrefill;
      this.stats.decodeTokens += stepDecode;
      this.stats.peakWaiting = Math.max(
        this.stats.peakWaiting,
        this.waiting.length,
      );
      this.stats.peakRunning = Math.max(
        this.stats.peakRunning,
        this.running.length,
      );
      this.stats.waitingSum += this.waiting.length;
      this.history.push({
        step: this.step,
        running: this.running.length,
        waiting: this.waiting.length,
        free: this.free.size,
        prefill: stepPrefill,
        decode: stepDecode,
        queries: this.stats.queries,
        hits: this.stats.hits,
      });
      this.step++;
      return this.events;
    }

    _preempt(req) {
      this._freeRequestBlocks(req);
      req.numComputed = 0;
      req.hitBlocks = 0;
      req.state = "waiting";
      req.numPreemptions++;
      this._op({ op: "reset", id: req.id });
      this.waiting.unshift(req);
      this.stats.preemptions++;
      this._ev({ type: "preempt", req: req.id });
    }

    _finish(req) {
      const idx = this.running.indexOf(req);
      if (idx >= 0) this.running.splice(idx, 1);
      this._freeRequestBlocks(req);
      req.state = "finished";
      req.finishStep = this.step;
      this.finished.push(req);
      this.stats.completed++;
      this._ev({ type: "finish", req: req.id });
    }

    _ev(e) {
      this.events.push(e);
    }

    _op(o) {
      if (this.cfg.recordOps) this.ops.push(o);
    }

    // ----- 관측 -----

    poolSummary() {
      let inUse = 0;
      let shared = 0;
      let cachedFree = 0;
      let emptyFree = 0;
      for (let id = 1; id < this.blocks.length; id++) {
        const b = this.blocks[id];
        if (b.refCnt > 0) {
          inUse++;
          if (b.refCnt > 1) shared++;
        } else if (b.hash !== null) cachedFree++;
        else emptyFree++;
      }
      return { inUse, shared, cachedFree, emptyFree };
    }

    summary() {
      const done = this.finished;
      const ttft = done
        .map((r) => r.firstTokenStep - r.arrivalStep + 1)
        .sort((a, b) => a - b);
      const pct = (p) =>
        ttft.length
          ? ttft[Math.min(ttft.length - 1, Math.floor(p * ttft.length))]
          : 0;
      const mean = ttft.length
        ? ttft.reduce((a, b) => a + b, 0) / ttft.length
        : 0;
      const promptTokens = done.reduce((a, r) => a + r.promptLen, 0);
      return {
        steps: this.step,
        arrived: this.stats.arrived,
        completed: this.stats.completed,
        queries: this.stats.queries,
        hits: this.stats.hits,
        hitRate: this.stats.queries ? this.stats.hits / this.stats.queries : 0,
        prefillTokens: this.stats.prefillTokens,
        promptTokensCompleted: promptTokens,
        ttftMean: mean,
        ttftP50: pct(0.5),
        ttftP95: pct(0.95),
        evictions: this.stats.evictions,
        preemptions: this.stats.preemptions,
        peakWaiting: this.stats.peakWaiting,
        peakRunning: this.stats.peakRunning,
        meanWaiting: this.step ? this.stats.waitingSum / this.step : 0,
      };
    }
  }

  // ---------- workload: 계속 들어오는 입력 ----------

  function poisson(rnd, lambda) {
    const L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= rnd();
    } while (p > L);
    return k - 1;
  }

  function randInt(rnd, lo, hi) {
    return lo + Math.floor(rnd() * (hi - lo + 1));
  }

  // segs 목록으로 token 열을 만든다. seg: { key, n, kind, family }
  function buildPrompt(parts) {
    const tokens = [];
    const segs = [];
    for (const p of parts) {
      const start = tokens.length;
      const t = p.tokens || tokensFor(p.key, p.n);
      for (const x of t) tokens.push(x);
      segs.push({
        start,
        end: tokens.length,
        kind: p.kind,
        family: p.family,
        label: p.label || p.kind,
      });
    }
    return { tokens, segs };
  }

  const SCENARIOS = {
    "shared-system": {
      title: "공통 system prompt + 요청마다 다른 질문",
      desc: "모든 요청이 같은 300 token system prompt로 시작하고 뒤의 질문만 다르다. block이 16 token이면 앞 18 block(288 token)을 모든 요청이 함께 쓴다.",
      rate: 0.2,
      make(ctx) {
        const rnd = ctx.rnd;
        const n = ctx.seq++;
        return {
          parts: [
            { key: "sys:app", n: 300, kind: "system", family: "app" },
            {
              key: "user:" + n,
              n: randInt(rnd, 24, 72),
              kind: "user",
              family: "req" + n,
            },
          ],
          out: randInt(rnd, 16, 48),
          family: "app",
        };
      },
    },
    "multi-turn": {
      title: "여러 세션의 multi-turn 대화가 번갈아 도착",
      desc: "6개 세션이 턴을 이어 간다. 다음 턴의 prompt는 이전 턴의 prompt와 응답을 그대로 앞에 둔다. 다른 세션이 사이에 끼어도 block이 evict되기 전이면 이전 턴 전체가 hit한다.",
      rate: 0.2,
      sessions: 6,
      maxTurns: 6,
      make(ctx) {
        const rnd = ctx.rnd;
        if (!ctx.sessions) {
          ctx.sessions = [];
          ctx.nextSession = 0;
          for (let i = 0; i < this.sessions; i++) {
            ctx.sessions.push(this._newSession(ctx));
          }
        }
        const eligible = ctx.sessions.filter((s) => s.readyAt <= ctx.step);
        if (!eligible.length) return null;
        const s = eligible[Math.floor(rnd() * eligible.length)];
        const userLen = randInt(rnd, 16, 40);
        const outLen = randInt(rnd, 24, 56);
        const turn = s.turn++;
        const userTokens = tokensFor(`s${s.id}:u${turn}`, userLen);
        const outTokens = tokensFor(`s${s.id}:a${turn}`, outLen);
        const parts = s.history.concat([
          {
            tokens: userTokens,
            kind: "user",
            family: "s" + s.id,
            label: `user ${turn + 1}`,
          },
        ]);
        // 다음 턴은 이번 prompt와 이번 응답을 그대로 앞에 둔다.
        s.history = parts.concat([
          {
            tokens: outTokens,
            kind: "history",
            family: "s" + s.id,
            label: `assistant ${turn + 1}`,
          },
        ]);
        s.history = s.history.map((p) =>
          p.kind === "user" ? Object.assign({}, p, { kind: "history" }) : p,
        );
        // 다음 턴의 도착은 engine의 실제 완료가 아니라 응답 길이로 정한다. cache on/off에 같은 입력을
        // 주기 위해서이며, 대기가 길어지는 작은 pool에서는 이전 턴이 끝나기 전에 도착할 수 있다.
        s.readyAt = ctx.step + outLen + randInt(rnd, 20, 50);
        const family = "s" + s.id;
        if (s.turn >= this.maxTurns) {
          ctx.sessions[ctx.sessions.indexOf(s)] = this._newSession(ctx);
        }
        return { parts, outTokens, family, session: s.id, turn };
      },
      _newSession(ctx) {
        const id = ctx.nextSession++;
        return {
          id,
          turn: 0,
          readyAt: ctx.step,
          history: [{ key: "sys:chat", n: 150, kind: "system", family: "app" }],
        };
      },
    },
    "dynamic-head": {
      title: "prompt 맨 앞에 요청마다 바뀌는 값",
      desc: "같은 300 token system prompt를 쓰지만 그 앞에 요청마다 다른 4 token(시각, 요청 ID 같은 값)이 붙는다. 첫 block의 hash가 달라져 chain 전체가 빗나간다.",
      rate: 0.2,
      make(ctx) {
        const rnd = ctx.rnd;
        const n = ctx.seq++;
        return {
          parts: [
            { key: "ts:" + n, n: 4, kind: "dynamic", family: "req" + n },
            { key: "sys:app", n: 300, kind: "system", family: "app" },
            {
              key: "user:" + n,
              n: randInt(rnd, 24, 72),
              kind: "user",
              family: "req" + n,
            },
          ],
          out: randInt(rnd, 16, 48),
          family: "app",
        };
      },
    },
    "many-tenants": {
      title: "system prompt가 다른 tenant 12개 (인기 편중)",
      desc: "tenant마다 250 token system prompt가 다르고 요청 빈도는 Zipf 분포를 따른다. pool이 모든 prefix를 담지 못하면 드물게 오는 tenant의 block부터 evict된다.",
      rate: 0.2,
      tenants: 12,
      make(ctx) {
        const rnd = ctx.rnd;
        const n = ctx.seq++;
        if (!ctx.cdf) {
          const w = [];
          let sum = 0;
          for (let i = 1; i <= this.tenants; i++) {
            sum += 1 / i;
            w.push(sum);
          }
          ctx.cdf = w.map((x) => x / sum);
        }
        const u = rnd();
        const t = ctx.cdf.findIndex((c) => u <= c);
        return {
          parts: [
            { key: "sys:tenant" + t, n: 250, kind: "system", family: "t" + t },
            {
              key: "user:" + n,
              n: randInt(rnd, 24, 72),
              kind: "user",
              family: "req" + n,
            },
          ],
          out: randInt(rnd, 16, 48),
          family: "t" + t,
        };
      },
    },
    "cache-salt": {
      title: "같은 prompt, tenant별 cache_salt",
      desc: "세 tenant가 글자 하나 다르지 않은 system prompt를 쓰지만 요청에 서로 다른 cache_salt를 넣는다. 같은 token인데도 hash chain이 tenant마다 따로 생긴다.",
      rate: 0.2,
      make(ctx) {
        const rnd = ctx.rnd;
        const n = ctx.seq++;
        const t = Math.floor(rnd() * 3);
        return {
          parts: [
            { key: "sys:app", n: 300, kind: "system", family: "salt" + t },
            {
              key: "user:" + n,
              n: randInt(rnd, 24, 72),
              kind: "user",
              family: "req" + n,
            },
          ],
          out: randInt(rnd, 16, 48),
          family: "salt" + t,
          salt: "tenant-" + "abc"[t],
        };
      },
    },
  };

  // 입력 흐름은 engine 상태를 보지 않는다. 같은 seed면 cache on/off 양쪽에 같은 요청이 같은 step에 도착한다.
  class Workload {
    constructor(name, opts) {
      this.name = name;
      this.scn = SCENARIOS[name];
      if (!this.scn) throw new Error("unknown scenario: " + name);
      const o = opts || {};
      this.rate = o.rate != null ? o.rate : this.scn.rate;
      this.ctx = { rnd: mulberry32(o.seed != null ? o.seed : 1), seq: 0, step: 0 };
      this.nextId = 0;
    }
    arrivals(step) {
      this.ctx.step = step;
      const k = poisson(this.ctx.rnd, this.rate);
      const out = [];
      for (let i = 0; i < k; i++) {
        const m = this.scn.make(this.ctx);
        if (!m) continue;
        const built = buildPrompt(m.parts);
        const id = "r" + this.nextId++;
        out.push({
          id,
          tokens: built.tokens,
          segs: built.segs,
          salt: m.salt || "",
          outputTokens: m.outTokens || tokensFor("out:" + id, m.out),
          meta: { family: m.family, session: m.session, turn: m.turn },
        });
      }
      return out;
    }
  }

  // workload 하나를 engine에 N step 동안 흘려 넣고, 그 뒤 남은 요청이 끝날 때까지 돌린다.
  function run(scenario, config, opts) {
    const o = Object.assign({ steps: 2000, seed: 1, drain: true }, opts || {});
    const engine = new Engine(config);
    const wl = new Workload(scenario, { seed: o.seed, rate: o.rate });
    for (let s = 0; s < o.steps; s++) {
      for (const spec of wl.arrivals(s)) engine.addRequest(spec);
      engine.tick();
    }
    let guard = 0;
    while (
      o.drain &&
      (engine.waiting.length || engine.running.length) &&
      guard++ < 200000
    ) {
      engine.tick();
    }
    return engine;
  }

  return {
    Engine,
    Workload,
    SCENARIOS,
    DEFAULTS,
    run,
    tokensFor,
    hashBlock,
    mulberry32,
    buildPrompt,
  };
});
