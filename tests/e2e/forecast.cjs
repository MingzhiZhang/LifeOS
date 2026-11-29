const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${m} ${x}`); if (!c) fails++; };
const SHOT = process.env.SHOTS || require('os').tmpdir() + '/';
const URL = process.env.LIFEOS_URL || 'http://localhost:5173/';
(async () => {
  const b = await chromium.launch();
  for (const [lang, dev] of [['zh-CN', null], ['en-US', null], ['zh-CN', 'iPhone 13']]) {
    const zh = lang === 'zh-CN';
    const ctx = await b.newContext(dev ? { ...devices[dev], locale: lang } : { viewport: { width: 1440, height: 1000 }, locale: lang });
    await ctx.addInitScript(() => sessionStorage.setItem('lifeos:booted', '1'));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL); await p.getByRole('button', { name: /Explore with demo data|示例数据/ }).first().click(); await p.waitForTimeout(1500);
    const run = (fn) => p.evaluate(async (fn) => { const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/store/store.ts')); const m = await import(url); return new Function('m', fn)(m); }, fn);
    const info = await run(`const s=m.getState(); return { log: s.citationLog.length, years: (s.scholar.byYear||[]).map(y=>y.year+':'+y.citations).join(' ') }`);
    console.log(lang, JSON.stringify(info));
    // the Today tile: no XP numbers, sorted by XP; later items listed
    await run(`const a=m.actions; const t=Date.now(); a.addQuest({title:'Z-easy',kind:'once',attr:'craft',difficulty:'easy'}); a.addQuest({title:'Z-hard',kind:'once',attr:'craft',difficulty:'hard'});
      const l1=a.addQuest({title:'Later far',kind:'once',attr:'craft',difficulty:'normal'}); const l2=a.addQuest({title:'Later near',kind:'once',attr:'craft',difficulty:'normal'});
      const d=(n)=>{const x=new Date(); x.setDate(x.getDate()+n); return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')}; a.moveQuest(l1,d(9)); a.moveQuest(l2,d(2)); return 1`);
    await p.waitForTimeout(400);
    if (!dev) {
      const tile = p.locator('.w-quests');
      ok(await tile.locator('.mq-xp').count() === 0, `${lang}: no XP numbers on the tile`);
      const xpOrder = await run(`const s=m.getState(); return 1`);
      const titles = await tile.locator('.mini-quests li .mq-title').allInnerTexts();
      const iHard = titles.findIndex((t) => t.includes('Z-hard')), iEasy = titles.findIndex((t) => t.includes('Z-easy'));
      ok(iHard >= 0 && (iEasy < 0 || iHard < iEasy), `${lang}: hard before easy`, titles.join(' | '));
      const later = await tile.locator('.mq-later li').allInnerTexts();
      ok(later.length === 2 && later[0].includes('Later near') && later[1].includes('Later far'), `${lang}: later ones, soonest first`, later.join(' | '));
      await tile.screenshot({ path: `${SHOT}tile-${lang}.png` });
    }
    // research forecast
    await p.evaluate(() => (location.hash = '/research')); await p.waitForTimeout(900);
    await p.getByRole('button', { name: zh ? '预测' : 'Forecast' }).click(); await p.waitForTimeout(500);
    const cf = p.locator('.cf');
    ok(await cf.count() === 1, `${lang}${dev ? ' phone' : ''}: forecast shows`);
    const head = await cf.locator('.cf-head').innerText().catch(() => '');
    ok(/\d/.test(head), `${lang}: prediction text`, head.replace(/\s+/g, ' '));
    await cf.getByRole('tab', { name: zh ? '2 年' : '2 yr' }).click(); await p.waitForTimeout(300);
    const head2 = await cf.locator('.cf-head').innerText();
    const n = (s) => +(s.match(/[\d,]+(?= 次引用| citations)/)?.[0] || '0').replace(/,/g, '');
    ok(n(head2) >= n(head), `${lang}: 2 years ahead ≥ 1 year ahead`, `${n(head)} → ${n(head2)}`);
    ok(await cf.locator('.cf-band').count() === 1 && await cf.locator('.cf-fit').count() === 1, `${lang}: band and fitted curve drawn`);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(over === 0, `${lang}: no sideways scroll`);
    await cf.scrollIntoViewIfNeeded();
    await p.locator('.card', { has: cf }).screenshot({ path: `${SHOT}cf-${lang}${dev ? '-phone' : ''}.png` });
    // turn it off again
    await p.getByRole('button', { name: zh ? '预测' : 'Forecast' }).click(); await p.waitForTimeout(200);
    ok(await p.locator('.cf').count() === 0, `${lang}: forecast can be turned off`);
    ok(!errs.length, `${lang}: no errors`, errs.join('|'));
    await ctx.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close();
})();
