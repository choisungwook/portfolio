// viz/index.html을 headless Chromium으로 열어 세 가지를 확인한다.
// 1) 외부 요청이 0건인가  2) 화면 숫자가 수식과 같은가  3) 60초 서빙 시뮬레이션의 결과표
// 실행: node scripts/verify.mjs [--shots]
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

// createRequire로 불러오면 전역에 설치한 playwright도 NODE_PATH로 찾는다.
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = pathToFileURL(path.join(root, 'viz/index.html')).href;
const shots = process.argv.includes('--shots');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: shots ? 2 : 1 });
const requests = [], errors = [];
page.on('request', r => requests.push(r.url()));
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.waitForTimeout(500);

const stat = async i => (await page.locator('.stat b').nth(i).textContent()).trim();
const shot = async name => { if (shots) await page.screenshot({ path: path.join(root, 'imgs', name) }); };
const setRange = (i, v) => page.locator('#controls input[type=range]').nth(i).evaluate((el, val) => {
  el.value = val; el.dispatchEvent(new Event('input'));
}, v);

// 장면 ①: 고객 8명
await setRange(0, 8);
assert.equal(await stat(0), '8대');
assert.equal(await stat(1), '112.0GB');
await page.waitForTimeout(1500); await shot('scene1-full-finetuning.png');
await page.click('button[data-value=lora]');
assert.equal(await stat(0), '1대');
assert.equal(await stat(1), '14.1GB');
assert.equal(await stat(2), '8MB');
await page.waitForTimeout(1500); await shot('scene1-lora.png');

// 장면 ②: r=8이면 2*4096*8 = 65,536
await page.click('nav button[data-scene="1"]');
await setRange(0, 3);
assert.equal(await stat(0), '16,777,216');
assert.equal(await stat(1), '65,536');
assert.equal(await stat(2), '0.39%');
await setRange(0, 1);
const before = await page.evaluate(() => window.loraViz.state.s2.p);
assert.ok(before < 0.2, '학습 재생은 ΔW=0 근처에서 시작한다');
await page.waitForTimeout(3200); await shot('scene2-low-rank.png');

// 장면 ③: 화면에서 건너뛴 결과와 화면 없는 계산이 같아야 한다
await page.click('nav button[data-scene="2"]');
await page.waitForTimeout(4000); await shot('scene3-dedicated-model.png');
await page.click('button[data-value=multi]');
await page.waitForTimeout(4000); await shot('scene3-multi-lora.png');
await page.click('#skip'); await page.waitForTimeout(400);
const headless = await page.evaluate(() => window.loraViz.runServing({ mode: 'multi', rate: 10, adapters: 6 }));
assert.equal(await stat(0), `${headless.throughput.toFixed(1)}건/초`);
assert.equal(await stat(1), `${headless.latency.toFixed(2)}초`);

// 장면 ④: 주기를 건너뛰며 어느 시점에도 slot 수와 batch 규칙이 지켜지는지 본다
await page.click('nav button[data-scene="3"]');
for (const maxLoras of [2, 1, 4]) {
  await setRange(0, maxLoras);
  let prevWaiting = [];
  for (let i = 0; i < 6; i++) {
    const st = await page.evaluate(() => {
      const s = window.loraViz.state.s4; s.t += 9;
      return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r({
        slots: s.slots, batch: s.batch.map(q => q.adapter), waiting: s.waiting.map(q => q.id), carried: [...s.carried], max: s.maxLoras }))));
    });
    assert.equal(st.slots.length, maxLoras);
    assert.ok(new Set(st.batch).size <= maxLoras, 'batch의 adapter 종류는 slot 수 이하');
    assert.ok(st.batch.every(a => st.slots.includes(a)), 'batch의 adapter는 모두 GPU slot에 있다');
    assert.ok(st.batch.length >= 1);
    assert.deepEqual(st.carried.sort(), prevWaiting.sort(), '지난 주기에 기다린 요청만 입구에서 시작한다');
    prevWaiting = st.waiting;
  }
}
await setRange(0, 3);
for (let i = 0; i < 3; i++) { await page.evaluate(() => { window.loraViz.state.s4.t += 9; }); await page.waitForTimeout(100); }
await page.evaluate(() => { const s = window.loraViz.state.s4; s.t = Math.floor(s.t / 9) * 9 + 9 * 0.6; });
await page.waitForTimeout(600); await shot('scene4-vllm.png');

// 결과표
const table = await page.evaluate(() => {
  const rows = [];
  for (const [rate, adapters] of [[10, 1], [18, 1], [10, 6], [10, 12], [16, 12]])
    for (const mode of ['full', 'merged', 'multi']) {
      const r = window.loraViz.runServing({ mode, rate, adapters });
      rows.push({ '초당 요청': rate, 'adapter 수': adapters, 방식: mode, '처리량(건/초)': r.throughput.toFixed(1),
        '평균 응답(초)': r.latency.toFixed(2), '남은 대기': r.queue, '평균 batch': r.avgBatch.toFixed(1), '교체 횟수': r.switches });
    }
  return rows;
});
console.table(table);

const external = requests.filter(u => !u.startsWith('file://'));
console.log(`요청 ${requests.length}건, 외부 요청 ${external.length}건, 콘솔 오류 ${errors.length}건`);
assert.deepEqual(external, []);
assert.deepEqual(errors, []);
await browser.close();
console.log('OK');
