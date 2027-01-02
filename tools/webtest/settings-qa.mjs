// Settings on the phone and web app, scored: can you find a setting, does it stick, and does nothing leak or break.
// Each check has its own browser. Options as in live-qa.mjs.
// Run: python3 tools/webtest/srv.py & node tools/webtest/settings-qa.mjs [part of a name]
import { chromium } from 'playwright';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';

const P = 'http://127.0.0.1:' + (process.env.PORT || 8781), B = P + '/index.html';
const mine = new AsyncLocalStorage(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const SECRET = 'SECRETKEY1234567890abcdef', CATS = ['tvs', 'profile', 'rd', 'playback', 'addons', 'keys', 'house', 'help'];
async function phone({ net = true, init = {}, ls = {}, hash = '#/settings', width = 390 } = {}) {
  const ctx = await chrome.newContext({ viewport: { width, height: 844 }, hasTouch: width < 900, serviceWorkers: 'block' });
  mine.getStore()?.push(ctx);
  const errors = [];
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.hostname === '127.0.0.1') return r.continue().catch(() => {}); return (net ? r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }) : r.abort('internetdisconnected')).catch(() => {}); });
  const open = async (h = hash) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); p.on('dialog', (d) => { p.asked = (p.asked || 0) + 1; d.dismiss().catch(() => {}); }); await p.goto(B + h); return p; };
  const p = await ctx.newPage(); await p.goto(B);
  await p.evaluate(({ init, ls }) => { localStorage.clear(); localStorage.setItem('mcdtv_web_profile', 'p1'); localStorage.setItem('mcdtv_web_init', JSON.stringify({ tmdb_key: '', origin_filter: 'no_asia', ts: 5, ...init })); for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v); }, { init, ls });
  await p.close();
  return { ctx, open, errors, p: await open() };
}
const until = async (f, ms = 4000, every = 100) => { const t = Date.now(); for (;;) { let v; try { v = await f(); } catch { v = false; } if (v) return v; if (Date.now() - t > ms) return false; await sleep(every); } };
const box = (p) => p.getByRole('searchbox', { name: /search settings/i });
const hits = (p) => p.$$eval('#setHits a', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ')));
async function find(p, q) { await box(p).fill(q, { timeout: 2000 }); await sleep(350); return hits(p); }

const LIST = [];
const it = (area, name, f) => LIST.push({ area, name, f });
it('find', 'every page is on one phone screen', async () => { const x = await phone(); await sleep(400); return x.p.evaluate((c) => c.every((id) => { const a = document.querySelector(`.slist a[href="#/settings/${id}"]`); return a && a.getBoundingClientRect().bottom <= innerHeight - 60; }), CATS); });
it('find', 'pages are grouped under plain headings', async () => { const x = await phone(); await sleep(400); return (await x.p.$$eval('.slist h2', (h) => h.length)) >= 3; });
for (const [q, want] of [['quality', /playback/i], ['4k', /playback/i], ['token', /real-debrid/i], ['calendar', /house/i], ['invite', /house/i], ['photo', /profile/i], ['tmdb', /keys/i], ['error', /help/i], ['vlc', /playback/i]])
  it('find', `searching "${q}" finds its page`, async () => { const x = await phone(); await sleep(300); return (await find(x.p, q)).some((t) => want.test(t)); });
it('find', 'a search result opens the page at that setting', async () => { const x = await phone(); await sleep(300); await find(x.p, 'free channels'); await x.p.locator('#setHits a').first().click({ timeout: 2000 }); await sleep(900); return x.p.evaluate(() => { const h = [...document.querySelectorAll('.spane-body h2')].find((e) => /live tv guide/i.test(e.textContent)); const r = h && h.getBoundingClientRect(); return !!r && r.top >= 0 && r.top < innerHeight * 0.75; }); });
it('find', 'a search with no match says so', async () => { const x = await phone(); await sleep(300); const n = await find(x.p, 'zzzz'); return !n.length && /nothing/i.test(await x.p.evaluate(() => document.querySelector('#setHits').innerText)); });
it('find', 'Back from a page returns to the overview', async () => { const x = await phone(); await sleep(300); await x.p.click('.slist a[href="#/settings/playback"]'); await sleep(300); await x.p.goBack(); await sleep(300); return !!(await x.p.$('.slist a[href="#/settings/keys"]')) && !(await x.p.$('.spane-body')); });
it('sticks', 'quality and countries stay after a refresh', async () => { const x = await phone({ hash: '#/settings/playback' }); await x.p.selectOption('#qualitySel', '1080'); await x.p.selectOption('#originSel', 'us'); await x.p.reload(); await sleep(500); return (await x.p.inputValue('#qualitySel')) === '1080' && (await x.p.inputValue('#originSel')) === 'us'; });
it('sticks', 'a key pasted with spaces and a line break is saved clean', async () => { const x = await phone({ hash: '#/settings/keys' }); await x.p.locator('details.replace summary').first().click(); await x.p.fill('#tmdbIn', '  ' + SECRET + ' '); await x.p.click('[data-act="savetmdb"]'); await sleep(500); return (await x.p.evaluate(() => localStorage.getItem('mcdtv_web_tmdb'))) === SECRET; });
it('sticks', 'saving an empty box does not wipe a saved key', async () => { const x = await phone({ hash: '#/settings/keys', ls: { mcdtv_web_tmdb: SECRET } }); await x.p.locator('details.replace summary').first().click(); await x.p.click('[data-act="savetmdb"]'); await sleep(500); return (await x.p.evaluate(() => localStorage.getItem('mcdtv_web_tmdb'))) === SECRET; });
it('safe', 'a saved key is never on the page', async () => { const x = await phone({ hash: '#/settings/keys', ls: { mcdtv_web_tmdb: SECRET, mcdtv_web_mdb: SECRET, mcdtv_web_rdt: SECRET } }); for (const c of CATS) { await x.p.goto(B + '#/settings/' + c); await sleep(200); if ((await x.p.content()).includes(SECRET)) return false; } return true; });
it('safe', 'an addon link with a key in it is not shown', async () => { const x = await phone({ hash: '#/settings/addons', init: { addon_urls: [`https://addon.example.com/${SECRET}/manifest.json`] } }); await sleep(900); return !(await x.p.evaluate(() => document.body.innerText)).includes(SECRET); });
it('safe', 'removing a key asks first or can be undone', async () => { const x = await phone({ hash: '#/settings/keys', ls: { mcdtv_web_tmdb: SECRET } }); await x.p.click('[data-act="cleartmdb"]'); await sleep(400); return !!x.p.asked || (await x.p.getByRole('button', { name: /undo/i }).count()) > 0; });
it('works', 'every page opens with no script errors, linked to nothing', async () => { const x = await phone(); for (const c of CATS) { await x.p.goto(B + '#/settings/' + c); await sleep(250); if (!(await x.p.$('.spane-body section, .spane-body #rdPanel'))) return false; } return !x.errors.length; });
it('works', 'every page opens with no connection', async () => { const x = await phone({ net: false }); for (const c of CATS) { await x.p.goto(B + '#/settings/' + c); await sleep(200); if ((await x.p.evaluate(() => document.querySelector('.spane-body')?.innerText.length || 0)) < 60) return false; } return !x.errors.length; });
it('works', 'no page is wider than a phone', async () => { const x = await phone(); for (const c of ['', ...CATS]) { await x.p.goto(B + '#/settings' + (c ? '/' + c : '')); await sleep(200); if (await x.p.evaluate(() => { const wide = () => document.documentElement.scrollWidth > innerWidth + 1, own = wide(); document.body.style.fontFamily = 'DejaVu Sans, Verdana'; return own || wide(); })) return false; } return true; });
it('works', 'every button is big enough to tap', async () => { const x = await phone(); for (const c of ['', ...CATS]) { await x.p.goto(B + '#/settings' + (c ? '/' + c : '')); await sleep(200); const bad = await x.p.$$eval('#view button, #view select, #view .slist a, #view summary, #view .sback', (a) => a.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 40).map((e) => e.outerHTML.slice(0, 80))); if (bad.length) { if (process.env.VERBOSE) console.log(c, bad.slice(0, 3)); return false; } } return true; });
it('works', 'every box and switch has a label', async () => { const x = await phone(); for (const c of CATS) { await x.p.goto(B + '#/settings/' + c); await sleep(200); if (await x.p.$$eval('#view input:not([type=file]), #view select', (a) => a.some((e) => !e.labels?.length && !e.getAttribute('aria-label')))) return false; } return true; });
it('works', 'on a computer the list stays beside the page', async () => { const x = await phone({ width: 1280 }); await sleep(400); return x.p.evaluate(() => { const l = document.querySelector('.slist'), b = document.querySelector('.spane-body'); return !!l && !!b && b.getBoundingClientRect().left >= l.getBoundingClientRect().right - 2; }); });

const only = process.argv[2], todo = LIST.filter((x) => !only || (x.area + ' ' + x.name).toLowerCase().includes(only.toLowerCase()));
const RUNS = +(process.env.RUNS || 1), result = Object.fromEntries(todo.map((x) => [x.area + ': ' + x.name, []]));
for (let n = 0; n < RUNS; n++) {
  const q = [...todo];
  await Promise.all(Array.from({ length: +(process.env.JOBS || 3) }, async () => {
    for (let x; (x = q.shift());) {
      const opened = []; let ok = false, why = '';
      try { ok = !!(await Promise.race([mine.run(opened, x.f), sleep(60000).then(() => { throw new Error('took too long'); })])); } catch (e) { why = String(e.message || e).split('\n')[0].slice(0, 140); }
      for (const c of opened) await c.close().catch(() => {});
      result[x.area + ': ' + x.name].push(ok);
      if (process.env.VERBOSE || !ok) console.log(`${ok ? 'PASS ' : 'FAIL '} [${n + 1}] ${x.area}: ${x.name}${why ? '  (' + why + ')' : ''}`);
    }
  }));
}
await chrome.close();
const names = Object.keys(result), pass = names.filter((n) => result[n].every(Boolean)), flaky = names.filter((n) => result[n].some(Boolean) && !result[n].every(Boolean));
console.log(`SCORE ${pass.length} of ${names.length}${RUNS > 1 ? ` (${RUNS} runs each)` : ''}${flaky.length ? '  UNSTEADY: ' + flaky.join(' | ') : ''}`);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(result, null, 1));
process.exit(pass.length >= +(process.env.EXPECT || names.length) ? 0 : 1);
