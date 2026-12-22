// engine이 수행한 연산과 그 결과(block id 목록)를 JSON으로 내보낸다.
// 사용: node verify/export_trace.js <scenario> <numBlocks> <steps> <seed> <blockSize> > trace.json
const path = require("node:path");
const sim = require(path.join(__dirname, "..", "sim", "engine.js"));

const [
  scenario = "shared-system",
  numBlocks = "192",
  steps = "300",
  seed = "1",
  blockSize = "16",
] = process.argv.slice(2);
const config = {
  numBlocks: Number(numBlocks),
  blockSize: Number(blockSize),
  recordOps: true,
};
const engine = sim.run(scenario, config, {
  steps: Number(steps),
  seed: Number(seed),
});
process.stdout.write(
  JSON.stringify({
    scenario,
    seed: Number(seed),
    numBlocks: engine.cfg.numBlocks,
    blockSize: engine.cfg.blockSize,
    summary: engine.summary(),
    ops: engine.ops,
  }),
);
