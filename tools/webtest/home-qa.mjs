// Home on the phone and web app, scored: what a great Home does and the ways real people break it (bad Wi-Fi, a
// slow or failing TMDB, a refresh, two tabs, double taps, coming back from a title).
// TMDB is answered here, so every fault is exact. Each check has its own browser. Options as in live-qa.mjs.
// Run: python3 tools/webtest/srv.py & node tools/webtest/home-qa.mjs [part of a name]
import { chromium } from 'playwright';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';

const P = 'http://127.0.0.1:' + (process.env.PORT || 8781), B = P + '/index.html';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const mine = new AsyncLocalStorage(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

const GENRE = { movie: 35, tv: 18 };
const title = (type, id, name) => ({ id, [type === 'movie' ? 'title' : 'name']: name || `${type === 'movie' ? 'Movie' : 'Show'} ${id}`, media_type: type, [type === 'movie' ? 'release_date' : 'first_air_date']: '2024-05-01',
  genre_ids: [GENRE[type]], origin_country: ['US'], original_language: 'en', vote_count: 3000, vote_average: 7.5, poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, overview: 'About ' + id });
const run = (type, from, n) => Array.from({ length: n }, (_, i) => title(type, from + i));
/** TMDB and its faults. [shelf] names the row a request is for, so one row can fail alone. */
function lab(over = {}) { return { delay: 0, down: false, net: true, bad: new Set(), slow: new Set(), gone: new Set(), hits: 0, asked: [], key: 'ok', ...over }; }
const shelf = (u) => { const p = u.pathname; return /\/trending\//.test(p) ? 'trending' : /\/movie\/popular/.test(p) ? 'pm' : /\/tv\/popular/.test(p) ? 'ps' : /now_playing/.test(p) ? 'new' : /discover\/movie/.test(p) && u.searchParams.get('sort_by') === 'vote_average.desc' && u.searchParams.get('vote_count.gte') === '2500' ? 'top' : 'other'; };
function answer(L, u) {
  const p = u.pathname.replace(/^\/3/, ''); let m;
  if (L.key !== 'ok') return { status: 401, body: '{"status_code":7}' };
  if ((m = /^\/(movie|tv)\/(\d+)$/.exec(p))) return L.gone.has(+m[2]) ? { status: 404, body: '{}' } : { body: JSON.stringify({ ...title(m[1], +m[2]), genres: [{ id: GENRE[m[1]], name: 'x' }], seasons: [], similar: { results: run(m[1], 7000, 8) }, credits: { cast: [] } }) };
  const s = shelf(u), from = { trending: 100, pm: 200, ps: 300, new: 400, top: 500 }[s];
  if (from) return { body: JSON.stringify({ results: run(s === 'ps' ? 'tv' : 'movie', from, 12) }) };
  if (/^\/discover\/(movie|tv)/.test(p)) { const t = /movie/.test(p) ? 'movie' : 'tv'; return { body: JSON.stringify({ results: run(t, 600 + (+(u.searchParams.get('with_genres') || 0).toString().split(/\D/)[0] % 90) * 20, 12) }) }; }
  if (/similar|recommendations/.test(p)) return { body: JSON.stringify({ results: run('movie', 7000, 12) }) };
  return { body: '{"results":[]}' };
}
const CONT = [{ type: 'movie', id: 11, progress: 0.4, at: 3 }, { type: 'tv', id: 12, season: 2, episode: 5, progress: 0.2, at: 2 }, { type: 'movie', id: 13, progress: 0.7, at: 1 }];
async function phone(L, { profile = 'p1', cont = [], watchlist = [], init = {}, plists = null, hash = '#/', ls = {}, link = false } = {}) {
  const ctx = await chrome.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  mine.getStore()?.push(ctx);
  const errors = [];
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url()), h = u.hostname, send = (x) => r.fulfill({ status: x.status || 200, headers: CORS, body: x.body }).catch(() => {});
    if (h === '127.0.0.1') return r.continue().catch(() => {});
    if (!L.net) return r.abort('internetdisconnected').catch(() => {});
    if (h === 'api.themoviedb.org') {
      L.hits++; const s = shelf(u); L.asked.push(s);
      if (L.delay || L.slow.has(s)) await sleep(L.delay || 9000);
      if (L.down || L.bad.has(s)) return send({ status: 503, body: '{}' });
      return send(answer(L, u));
    }
    if (h === 'image.tmdb.org') return r.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="4"/>' }).catch(() => {});
    return send({ status: 404, body: '{}' });
  });
  const open = async (h = hash) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(String(e))); await p.goto(B + h); return p; };
  const p = await ctx.newPage(); await p.goto(B);
  await p.evaluate(({ profile, cont, watchlist, init, plists, ls }) => {
    localStorage.clear(); localStorage.setItem('mcdtv_web_profile', profile);
    localStorage.setItem('mcdtv_web_init', JSON.stringify({ tmdb_key: 'x', origin_filter: 'all', ts: 5, ...init }));
    localStorage.setItem('mcdtv_web_plists', JSON.stringify(plists || { [profile]: { watchlist, favorites: [], continue: cont, live_favorites: [], ts: 5 } }));
    for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, v);
  }, { profile, cont, watchlist, init, plists, ls });
  await p.close();
  return { ctx, open, errors, p: await open() };
}
const until = async (f, ms = 8000, every = 120) => { const t = Date.now(); for (;;) { let v; try { v = await f(); } catch { v = false; } if (v) return v; if (Date.now() - t > ms) return false; await sleep(every); } };
const cards = (p, id) => p.evaluate((id) => { const r = document.getElementById('row-' + id); return r && !r.classList.contains('hidden') ? [...r.querySelectorAll('.cap')].map((e) => e.textContent) : []; }, id);
const loaded = (p, id = 'trending', ms = 8000) => until(async () => (await cards(p, id)).length > 0, ms);
const text = (p) => p.evaluate(() => document.querySelector('#view').innerText);
const top = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }, sel);

const LIST = [];
const it = (area, name, f) => LIST.push({ area, name, f });
// What is first
it('first', 'with something to resume, Continue Watching is on the first screen', async () => { const x = await phone(lab(), { cont: CONT }); if (!(await loaded(x.p, 'continue'))) return false; await loaded(x.p); const y = await top(x.p, '#row-continue .wcard'); return y != null && y < 500; });
it('first', 'with nothing to resume, no empty row shows', async () => { const x = await phone(lab()); await loaded(x.p); return !(await cards(x.p, 'continue')).length && !(await x.p.evaluate(() => { const r = document.querySelector('#row-continue'); return r && r.offsetHeight > 0; })); });
it('first', 'a tap on Continue Watching goes to that title', async () => { const x = await phone(lab(), { cont: CONT }); await loaded(x.p, 'continue'); await x.p.locator('#row-continue .wcard a').first().click(); return !!(await until(async () => /#\/title\/movie\/11/.test(x.p.url()))); });
it('first', 'a title can be taken out of Continue Watching from Home, and stays out', async () => {
  const x = await phone(lab(), { cont: CONT }); await loaded(x.p, 'continue'); await x.p.locator('#row-continue').getByRole('button', { name: /remove/i }).first().click({ timeout: 2500 });
  if (!(await until(async () => (await cards(x.p, 'continue')).length === 2, 3000))) return false; await x.p.reload(); await loaded(x.p, 'continue'); await sleep(500); return !(await cards(x.p, 'continue')).includes('Movie 11');
});
it('first', 'a removed title can be put back right away', async () => {
  const x = await phone(lab(), { cont: CONT }); await loaded(x.p, 'continue'); await x.p.locator('#row-continue').getByRole('button', { name: /remove/i }).first().click({ timeout: 2500 });
  await x.p.getByRole('button', { name: /undo/i }).click({ timeout: 2500 }); return !!(await until(async () => (await cards(x.p, 'continue')).includes('Movie 11'), 3000));
});
it('first', 'favorite channels are on Home', async () => {
  const x = await phone(lab(), { init: { m3u_url: P + '/get.php?username=qf&password=p' }, plists: { p1: { watchlist: [], favorites: [], continue: [], live_favorites: ['#104', '#102'], ts: 5 } } }); await loaded(x.p);
  return !!(await until(() => x.p.evaluate(() => { const r = document.querySelector('#row-live'); return r && /CNN/.test(r.innerText) && /ESPN/.test(r.innerText); }), 8000));
});
it('first', 'the big banner is not the same title as the row under it', async () => { const x = await phone(lab()); await loaded(x.p); const h = await x.p.evaluate(() => [...document.querySelectorAll('#hero h1')].map((e) => e.textContent)); return h.length > 1 && new Set(h).size === h.length; });
// Weak connection
it('network', 'a second visit shows Home at once while TMDB is slow', async () => { const L = lab(), x = await phone(L); await loaded(x.p); await loaded(x.p, 'new'); await sleep(1500); L.delay = 12000; const p = await x.open(); await x.p.close(); return loaded(p, 'trending', 2500); });
it('network', 'the last Home stays when TMDB is down', async () => { const L = lab(), x = await phone(L); await loaded(x.p); await loaded(x.p, 'new'); await sleep(1500); L.down = true; const p = await x.open(); await x.p.close(); return (await loaded(p, 'trending', 5000)) && (await loaded(p, 'new', 3000)); });
it('network', 'Continue Watching still shows its titles when TMDB is down', async () => { const L = lab(), x = await phone(L, { cont: CONT }); await loaded(x.p, 'continue'); await sleep(1500); L.down = true; const p = await x.open(); await x.p.close(); return loaded(p, 'continue', 5000); });
it('network', 'with no connection it says so once, not once per row', async () => { const L = lab({ net: false }), x = await phone(L); await sleep(2500); const t = await text(x.p); const n = (t.match(/internet|connection|offline/gi) || []).length; return n >= 1 && n <= 2 && !/failed to fetch/i.test(t); });
it('network', 'it loads by itself when the connection comes back', async () => { const L = lab({ net: false }), x = await phone(L); await sleep(1500); await x.ctx.setOffline(true); await sleep(200); L.net = true; await x.ctx.setOffline(false); return loaded(x.p, 'trending', 8000); });
it('network', 'one slow row does not hold the others', async () => { const x = await phone(lab({ slow: new Set(['pm']) })); return (await loaded(x.p, 'trending', 4000)) && (await loaded(x.p, 'new', 4000)); });
it('network', 'one failed row leaves the rest, and can be tried again by itself', async () => {
  const L = lab({ bad: new Set(['pm']) }), x = await phone(L); if (!(await loaded(x.p))) return false; await sleep(800); const b = x.p.locator('#row-pm').getByRole('button', { name: /try again/i }); await b.waitFor({ timeout: 2500 }); L.bad.clear(); await sleep(1500); L.asked.length = 0; await b.click();
  return (await loaded(x.p, 'pm', 5000)) && !L.asked.some((s) => ['trending', 'ps', 'new', 'top'].includes(s)) && !x.errors.length;
});
it('network', 'one title that TMDB lost does not empty Continue Watching', async () => { const x = await phone(lab({ gone: new Set([12]) }), { cont: CONT }); return !!(await until(async () => { const c = await cards(x.p, 'continue'); return c.includes('Movie 11') && c.includes('Movie 13'); }, 6000)); });
it('network', 'My List says why when none of its titles could load, and Try again fills it', async () => {
  const L = lab({ down: true }), x = await phone(L, { watchlist: [{ type: 'movie', id: 21 }], hash: '#/list?tab=watchlist' }); const b = x.p.locator('#listWrap button'); await b.waitFor({ timeout: 20000 });
  L.down = false; await b.click(); return !!(await until(async () => (await x.p.$$('#listWrap .card')).length === 1));
});
it('page', 'today is the date on this phone, also late in the evening', async () => {
  const x = await phone(lab()); return x.p.evaluate(() => { const d = new Date(); d.setHours(23, 30); const R = Date; window.Date = class extends R { constructor(...a) { super(...(a.length ? a : [d.getTime()])); } }; const t = today(); window.Date = R; return +t.slice(8) === d.getDate(); });
});
it('network', 'a rejected TMDB key is named once', async () => { const x = await phone(lab({ key: 'bad' })); await sleep(2000); const t = await text(x.p); const n = (t.match(/key was rejected/gi) || []).length; return n >= 1 && n <= 2; });
// Moving around
it('moving', 'Back from a title returns to the same place on the page', async () => { const x = await phone(lab()); await loaded(x.p, 'new'); await sleep(500); await x.p.locator('#row-new .card').first().scrollIntoViewIfNeeded(); await sleep(200); await x.p.locator('#row-new .card').first().click(); await sleep(150); const y = await x.p.evaluate(() => [...scrollMem.values()].pop()); await sleep(900); await x.p.goBack(); await loaded(x.p, 'new'); await sleep(1300); return y > 600 && Math.abs((await x.p.evaluate(() => scrollY)) - y) < 80; });
it('moving', 'Back returns to the same place in a row scrolled sideways', async () => {
  const x = await phone(lab()); await loaded(x.p, 'trending'); await sleep(400); const c = x.p.locator('#row-trending .card').nth(7); await c.scrollIntoViewIfNeeded(); await sleep(400); const at = await x.p.evaluate(() => document.querySelector('#row-trending .scroller').scrollLeft); await c.click(); await sleep(900); await x.p.goBack(); await loaded(x.p, 'trending'); await sleep(1300);
  const now = await x.p.evaluate(() => document.querySelector('#row-trending .scroller').scrollLeft); return at > 300 && Math.abs(now - at) < 60;
});
it('moving', 'the banner can be swiped', async () => { const x = await phone(lab()); await until(() => x.p.$('#hero .slide.on h1')); const a = await x.p.textContent('#hero .slide.on h1');
  await x.p.evaluate(() => { const h = document.querySelector('#hero'), t = (n, x) => h.querySelector('.slide.on').dispatchEvent(new TouchEvent(n, { bubbles: true, cancelable: true, touches: n === 'touchend' ? [] : [new Touch({ identifier: 1, target: h, clientX: x, clientY: 300 })], changedTouches: [new Touch({ identifier: 1, target: h, clientX: x, clientY: 300 })] })); t('touchstart', 320); t('touchmove', 200); t('touchmove', 80); t('touchend', 80); });
  await sleep(300); return (await x.p.textContent('#hero .slide.on h1')) !== a; });
it('moving', 'the banner holds still once it has scrolled away', async () => { const x = await phone(lab()); await loaded(x.p, 'new'); await x.p.evaluate(() => scrollTo(0, 1600)); await sleep(300); const a = await x.p.textContent('#hero .slide.on h1'); await sleep(9500); return (await x.p.textContent('#hero .slide.on h1')) === a; });
it('moving', 'the banner dots are big enough to tap', async () => { const x = await phone(lab()); await until(() => x.p.$('#hero .dots button')); const b = await x.p.locator('#hero .dots button').first().boundingBox(); return b.height >= 24 && b.width >= 22; });
it('moving', 'switching profile fast shows only the last one', async () => {
  const x = await phone(lab(), { plists: { p1: { watchlist: [{ type: 'movie', id: 21 }], favorites: [], continue: [], live_favorites: [], ts: 5 }, p2: { watchlist: [{ type: 'movie', id: 22 }], favorites: [], continue: [], live_favorites: [], ts: 5 } } });
  await x.p.evaluate(() => { setProfile('p2'); route(); setProfile('p1'); route(); setProfile('p2'); route(); }); await loaded(x.p, 'watchlist'); await sleep(1200); const c = await cards(x.p, 'watchlist'); return c.length === 1 && c[0] === 'Movie 22';
});
// Two tabs, taps, the page as a whole
it('page', 'a watchlist change in another tab shows here', async () => { const x = await phone(lab(), { watchlist: [{ type: 'movie', id: 21 }] }); await loaded(x.p, 'watchlist'); const q = await x.open('#/live'); await sleep(500);
  await q.evaluate(() => { S.plists.p1.watchlist = [{ type: 'movie', id: 21 }, { type: 'movie', id: 25 }]; savePlists(); }); return !!(await until(async () => (await cards(x.p, 'watchlist')).length === 2, 4000)); });
it('page', 'coming back to Home does not ask TMDB for everything again', async () => { const L = lab(), x = await phone(L); await loaded(x.p, 'new'); await sleep(1500); L.hits = 0; await x.p.evaluate(() => { location.hash = '#/settings'; }); await sleep(400); await x.p.goBack(); await loaded(x.p, 'new'); await sleep(1000); return L.hits <= 3; });
it('page', 'a refresh keeps Continue Watching in order', async () => { const x = await phone(lab(), { cont: CONT }); await loaded(x.p, 'continue'); const a = await cards(x.p, 'continue'); await x.p.reload(); await loaded(x.p, 'continue'); return a.length === 3 && JSON.stringify(a) === JSON.stringify(await cards(x.p, 'continue')); });
it('page', 'no title is in two of the first three rows', async () => { const x = await phone(lab()); await loaded(x.p, 'new'); await sleep(1500); const all = await x.p.evaluate(() => [...document.querySelectorAll('.row:not(.hidden)')].slice(0, 3).flatMap((r) => [...r.querySelectorAll('a[href*="/title/"]')].map((a) => a.getAttribute('href')))); return all.length > 10 && new Set(all).size === all.length; });
it('page', 'Kids gets only its own rows', async () => { const x = await phone(lab(), { profile: 'p3', cont: [] }); await sleep(2500); const t = await text(x.p); return /family movies/i.test(t) && !/true crime|trending/i.test(t); });
it('page', 'no script errors, nothing wider than a phone', async () => { const x = await phone(lab(), { cont: CONT, watchlist: [{ type: 'movie', id: 21 }] }); await loaded(x.p, 'new'); await sleep(800); return !x.errors.length && (await x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); });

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
