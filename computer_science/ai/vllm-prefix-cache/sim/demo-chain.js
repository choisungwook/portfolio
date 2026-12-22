// 요청 세 개의 block hash를 나란히 찍어 chain이 어디서 갈라지는지 본다.
// 사용: node sim/demo-chain.js
const sim = require("./engine.js");

const BLOCK = 16;
const system = { key: "sys:app", n: 48, kind: "system", family: "app" };
const prompts = {
  A: [system, { key: "question-1", n: 20, kind: "user", family: "a" }],
  B: [system, { key: "question-2", n: 20, kind: "user", family: "b" }],
  C: [{ key: "timestamp", n: 4, kind: "dynamic", family: "c" }, system, { key: "question-1", n: 20, kind: "user", family: "c" }],
};

const engine = new sim.Engine({ numBlocks: 32, blockSize: BLOCK });
for (const [id, parts] of Object.entries(prompts)) {
  const { tokens, segs } = sim.buildPrompt(parts);
  const req = engine.addRequest({ id, tokens, segs, outputTokens: [1, 2, 3, 4, 5, 6, 7, 8] });
  engine.tick();
  const hashes = req.blockHashes.slice(0, Math.floor(tokens.length / BLOCK)).map((h) => h.slice(0, 6));
  console.log(
    `${id}: prompt ${String(tokens.length).padStart(2)} token | block hash ${hashes.join(" ")} | ` +
      `hit ${req.cachedTokens} token, pool block ${req.blocks.map((b) => b.id).join(",")}`,
  );
}
