const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${m} ${x}`); if (!c) fails++; };
const SHOT = process.env.SHOTS || require('os').tmpdir() + '/';
const URL = process.env.LIFEOS_URL || 'http://localhost:5173/';
(async () => {
  const b = await chromium.launch();
  for (const [lang, dev] of [['zh-CN', null], ['en-US', null], ['zh-CN', 'iPhone 13']]) {
    const zh = lang === 'zh-CN';
    const ctx = await b.newContext(dev ? { ...devices[dev], locale: lang } : { viewport: { width: 1400, height: 1000 }, locale: lang });
    await ctx.addInitScript(() => sessionStorage.setItem('lifeos:booted', '1'));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL); await p.getByRole('button', { name: /Explore with demo data|示例数据/ }).first().click(); await p.waitForTimeout(1500);
    const run = (fn) => p.evaluate(async (fn) => { const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/store/store.ts')); const m = await import(url); return new Function('m', fn)(m); }, fn);
    await run(`const a=m.actions; const s=m.getState(); const pid=s.projects[0].id; const g=s.milestones.find(x=>x.status!=='done'); a.saveMilestone({...g, projectId: pid});
      const st=a.addQuest({title:'${zh ? '第三章：实验' : 'Ch.3 experiments'}',kind:'once',attr:'craft',difficulty:'hard',projectId:pid,step:true});
      a.addQuest({title:'${zh ? '跑完消融实验' : 'Run ablations'}',kind:'once',attr:'craft',difficulty:'normal',projectId:pid,step:false,forStep:st}); window.__g=g.title; window.__p=s.projects[0].name; return 1`);
    // open via the Projects "Overview" button
    await p.evaluate(() => (location.hash = '/projects')); await p.waitForTimeout(700);
    await p.locator('.app-head-actions').getByRole('button', { name: zh ? '全景' : 'Overview' }).click(); await p.waitForTimeout(1200);
    const tree = p.locator('.tt');
    ok(await tree.count() === 1, `${lang}${dev ? ' phone' : ''}: overview opens from Projects`);
    const gTitle = await p.evaluate(() => window.__g), pName = await p.evaluate(() => window.__p);
    const goal = tree.locator('.tt-goal', { hasText: gTitle }).first();
    ok(await goal.locator('.tt-project', { hasText: pName }).count() === 1, `${lang}: project hangs under its goal`);
    const proj = goal.locator('.tt-project', { hasText: pName }).first();
    await proj.locator('summary').click({ position: { x: 6, y: 12 } }); await p.waitForTimeout(300);
    ok(await proj.locator('.tt-step', { hasText: zh ? '第三章' : 'Ch.3' }).count() === 1, `${lang}: step listed`);
    ok(await proj.locator('.tt-todo', { hasText: zh ? '跑完消融实验' : 'Run ablations' }).count() === 1, `${lang}: to-do under its step`);
    ok(await tree.locator('.tt-loose').count() === 1, `${lang}: projects without a goal listed apart`);
    // tick the step from the tree
    await proj.locator('.tt-step', { hasText: zh ? '第三章' : 'Ch.3' }).getByRole('checkbox').click(); await p.waitForTimeout(300);
    ok(await run(`return !!m.getState().quests.find(q=>q.title==='${zh ? '第三章：实验' : 'Ch.3 experiments'}').doneAt`), `${lang}: ticking a step works from the tree`);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(over === 0, `${lang}: no sideways scroll`);
    await proj.scrollIntoViewIfNeeded();
    await p.locator('[data-rm="tree"]').screenshot({ path: `${SHOT}tt-${lang}${dev ? '-phone' : ''}.png` });
    ok(!errs.length, `${lang}: no errors`, errs.join('|'));
    await ctx.close();
  }
  console.log(fails ? `${fails} FAILED` : 'ALL PASS'); await b.close();
})();
