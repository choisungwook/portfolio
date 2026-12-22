// 같은 입력 흐름을 prefix cache on/off로 흘려 보내고 결과를 표로 출력한다.
// 사용: node sim/run-scenarios.js
const sim = require("./engine.js");

const STEPS = 2000;
const SEED = 1;

function row(label, engine) {
  const s = engine.summary();
  return {
    조건: label,
    완료: `${s.completed}/${s.arrived}`,
    "hit rate": (s.hitRate * 100).toFixed(1) + "%",
    "계산한 prompt token": s.prefillTokens,
    "TTFT 평균(step)": s.ttftMean.toFixed(2),
    "TTFT p95(step)": s.ttftP95,
    "평균 대기 요청": s.meanWaiting.toFixed(2),
    eviction: s.evictions,
    preemption: s.preemptions,
    "끝난 step": s.steps,
  };
}

function compare(scenario, base) {
  const rows = [];
  for (const enableCaching of [true, false]) {
    const cfg = Object.assign({}, base, { enableCaching });
    const engine = sim.run(scenario, cfg, { steps: STEPS, seed: SEED });
    rows.push(row(enableCaching ? "cache on" : "cache off", engine));
  }
  return rows;
}

console.log(`# 시나리오별 cache on/off (pool 192 block, block 16 token, ${STEPS} step, seed ${SEED})`);
for (const name of Object.keys(sim.SCENARIOS)) {
  console.log(`\n## ${name}: ${sim.SCENARIOS[name].title}`);
  console.table(compare(name, {}));
}

console.log("\n# shared-system: 도착률(요청/step)을 올릴 때");
for (const rate of [0.1, 0.2, 0.3, 0.4]) {
  console.log(`\n## rate ${rate}`);
  const rows = [true, false].map((enableCaching) =>
    row(
      enableCaching ? "cache on" : "cache off",
      sim.run("shared-system", { enableCaching }, { steps: STEPS, seed: SEED, rate }),
    ),
  );
  console.table(rows);
}

console.log("\n# many-tenants: pool 크기에 따른 hit rate");
console.table(
  [64, 96, 128, 192, 256, 384].map((numBlocks) =>
    Object.assign(
      { "pool(block)": numBlocks },
      row("cache on", sim.run("many-tenants", { numBlocks }, { steps: STEPS, seed: SEED })),
    ),
  ),
);

console.log("\n# shared-system: 같은 token 용량(3072)에서 block size만 변경");
console.table(
  [
    { blockSize: 16, numBlocks: 192 },
    { blockSize: 32, numBlocks: 96 },
    { blockSize: 64, numBlocks: 48 },
  ].map((cfg) =>
    Object.assign(
      { "block size": cfg.blockSize },
      row("cache on", sim.run("shared-system", cfg, { steps: STEPS, seed: SEED })),
    ),
  ),
);
