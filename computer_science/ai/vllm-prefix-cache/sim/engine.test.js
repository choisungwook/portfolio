// engine이 지켜야 하는 불변식 검사. 사용: node --test sim/engine.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const sim = require("./engine.js");

const SCENARIOS = Object.keys(sim.SCENARIOS);

// 매 step 뒤 pool 전체를 훑어 참조 수와 free queue, hash 표가 서로 맞는지 본다.
function checkInvariants(engine) {
  const refs = new Map();
  for (const req of engine.running) {
    for (const b of req.blocks) refs.set(b.id, (refs.get(b.id) || 0) + 1);
  }
  const freeIds = new Set(engine.free.toArray().map((b) => b.id));
  assert.equal(freeIds.size, engine.free.size);
  for (let id = 1; id < engine.blocks.length; id++) {
    const b = engine.blocks[id];
    assert.equal(b.refCnt, refs.get(id) || 0, `block ${id} refCnt`);
    assert.equal(freeIds.has(id), b.refCnt === 0, `block ${id} free queue 소속`);
    if (b.hash !== null) assert.ok(engine.cached.get(b.hash).includes(id));
  }
  for (const [hash, ids] of engine.cached) {
    for (const id of ids) assert.equal(engine.blocks[id].hash, hash);
  }
}

for (const name of SCENARIOS) {
  test(`${name}: 작은 pool에서도 불변식이 유지되고 모든 요청이 끝난다`, () => {
    const engine = new sim.Engine({ numBlocks: 64 });
    const workload = new sim.Workload(name, { seed: 3 });
    for (let step = 0; step < 600; step++) {
      for (const spec of workload.arrivals(step)) engine.addRequest(spec);
      engine.tick();
      checkInvariants(engine);
    }
    while (engine.waiting.length || engine.running.length) engine.tick();
    checkInvariants(engine);
    assert.equal(engine.stats.completed, engine.stats.arrived);
    assert.equal(engine.free.size, engine.cfg.numBlocks);
  });
}

test("hit는 block 단위이고 마지막 token은 항상 다시 계산한다", () => {
  const engine = sim.run("shared-system", {}, { steps: 500, seed: 5 });
  for (const req of engine.finished) {
    assert.equal(req.cachedTokens % engine.cfg.blockSize, 0);
    assert.ok(req.cachedTokens <= req.promptLen - 1);
  }
});

test("cache를 끄면 hit가 없고 계산한 prompt token이 prompt 전체와 같다", () => {
  // preemption이 생기면 같은 prompt를 다시 계산하므로 pool을 넉넉히 둔다.
  const engine = sim.run(
    "shared-system",
    { enableCaching: false, numBlocks: 1024 },
    { steps: 500, seed: 5 },
  );
  const s = engine.summary();
  assert.equal(s.hits, 0);
  assert.equal(s.preemptions, 0);
  assert.equal(s.prefillTokens, s.promptTokensCompleted);
});

test("앞 4 token만 달라도 뒤의 같은 system prompt는 hit하지 않는다", () => {
  const engine = sim.run("dynamic-head", {}, { steps: 500, seed: 5 });
  assert.equal(engine.summary().hits, 0);
});

test("cache_salt가 다르면 같은 token이어도 block을 공유하지 않는다", () => {
  const engine = new sim.Engine({});
  const tokens = sim.tokensFor("same-prompt", 64);
  const make = (id, salt) => ({ id, tokens, salt, outputTokens: [1, 2, 3, 4] });
  engine.addRequest(make("a", "tenant-a"));
  engine.tick();
  engine.addRequest(make("b", "tenant-b"));
  engine.addRequest(make("c", "tenant-a"));
  engine.tick();
  assert.equal(engine.requests.get("b").cachedTokens, 0);
  assert.equal(engine.requests.get("c").cachedTokens, 48);
});

test("같은 seed는 같은 결과를 낸다", () => {
  const a = sim.run("multi-turn", {}, { steps: 400, seed: 9 }).summary();
  const b = sim.run("multi-turn", {}, { steps: 400, seed: 9 }).summary();
  assert.deepEqual(a, b);
});
