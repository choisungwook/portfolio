// viz/index.html 안의 시뮬레이션 모델(SIM-BEGIN ~ SIM-END 구간)을 그대로 꺼내 Node.js에서 정책별로 실행한다.
// 화면과 같은 코드를 쓰므로 6번 장면의 비교 표와 같은 값이 나온다. 외부 패키지는 필요 없다.
// 사용: node scripts/measure.mjs [--prefix=<가중치>] [초당 요청 수 ...]   (기본 0.6 0.9 1.2 1.4)
// --prefix는 EPP의 prefix 점수 가중치를 바꾼다. 기본은 3이고 대기열과 KV 가중치는 2로 고정이다.
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../viz/index.html', import.meta.url), 'utf8');
const code = html.split('/* SIM-BEGIN */')[1].split('/* SIM-END */')[0];
const { runBatch } = new Function(`${code}; return { runBatch };`)();

const argv = process.argv.slice(2);
const flag = argv.find(a => a.startsWith('--prefix='));
const weights = flag ? { queue: 2, kv: 2, prefix: Number(flag.split('=')[1]) } : undefined;
const args = argv.filter(a => !a.startsWith('--')).map(Number);
const rates = args.length ? args : [0.6, 0.9, 1.2, 1.4];
const name = { rr: 'Round Robin', lr: 'Least Request', epp: 'EPP' };
console.log('rate  policy         requests  ttft_p50  ttft_p95  cache_hit  max_waiting  waiting_at_end');
for (const rate of rates) {
  for (const policy of ['rr', 'lr', 'epp']) {
    const r = runBatch({ policy, rate, seed: 7, weights });
    console.log([rate.toFixed(1).padEnd(5), name[policy].padEnd(14), String(r.requests).padStart(8),
      r.ttftP50.toFixed(2).padStart(9), r.ttftP95.toFixed(2).padStart(9), (Math.round(r.hitRatio * 100) + '%').padStart(10),
      String(r.maxWaiting).padStart(12), String(r.waitingAtEnd).padStart(15)].join(' '));
  }
}
