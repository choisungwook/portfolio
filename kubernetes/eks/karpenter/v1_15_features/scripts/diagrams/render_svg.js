// SVG를 Gaegu 폰트로 렌더해 PNG로 저장한다. 사용: node render_svg.js <폰트 경로> <svg>...
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const [font, ...svgs] = process.argv.slice(2);
  const fontData = fs.readFileSync(font).toString('base64');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  for (const svg of svgs) {
    const body = fs.readFileSync(svg, 'utf8');
    await page.setContent(`<html><head><style>@font-face{font-family:Gaegu;src:url(data:font/ttf;base64,${fontData});}
      html,body{margin:0;background:#fff}</style></head><body>${body}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('svg').screenshot({ path: svg.replace(/\.svg$/, '.png') });
  }
  await browser.close();
})();
