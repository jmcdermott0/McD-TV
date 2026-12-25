// The Kids profile and the shared favorites, in the browser, with TMDB and the relay answered here.
// Kids: every Browse page, search, a person page, More Like This and a direct link to a title are opened with a TMDB
// that offers R, unrated and grown-up titles everywhere; none may show. A grown-up profile must still get them.
// Favorites: a star while the shared list can't be read writes nothing, and nobody's channels are lost later.
// Run: python3 tools/webtest/srv.py & node tools/webtest/kids-qa.mjs   (CHROME_PATH: optional Chromium binary)
import { chromium } from 'playwright';

const B = 'http://127.0.0.1:8781/index.html';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
const M = [[1, 'Good Family Film', 'PG'], [2, 'Bad R Comedy', 'R'], [3, 'Bad Unrated Cartoon', ''], [4, 'Bad Teen Film', 'PG-13'], [5, 'Good G Film', 'G']];
const S = [[11, 'Good Kids Show', [10762, 16]], [12, 'Bad Adult Cartoon', [16, 35]], [13, 'Bad Crime Show', [80]]];
const movie = ([id, title]) => ({ id, title, media_type: 'movie', release_date: '2020-01-01', genre_ids: [35, 10751], origin_country: ['US'], original_language: 'en', vote_count: 900, vote_average: 7, poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: '' });
const show = ([id, name, g]) => ({ id, name, media_type: 'tv', first_air_date: '2020-01-01', genre_ids: g, origin_country: ['US'], original_language: 'en', vote_count: 900, vote_average: 7, poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: '' });
const rel = (c) => ({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: c }] }] });
function answer(u) {
  const path = u.pathname.replace(/^\/3/, ''), q = u.searchParams; let m;
  if ((m = /^\/movie\/(\d+)\/release_dates$/.exec(path))) return rel((M.find((x) => x[0] === +m[1]) || [])[2] || '');
  // discover filters as TMDB does: by the ratings and genres asked for (an unrated film passes "lte", not a named list).
  if (path === '/discover/movie') { const c = (q.get('certification') || '').split('|').filter(Boolean); return { results: M.filter((x) => (c.length ? c.includes(x[2]) : true)).map(movie) }; }
  if (path === '/discover/tv') { const g = (q.get('with_genres') || '').split(/[,|]/).filter(Boolean).map(Number); return { results: S.filter((x) => !g.length || g.every((n) => x[2].includes(n))).map(show) }; }
  if ((m = /^\/movie\/(\d+)$/.exec(path))) { const x = M.find((y) => y[0] === +m[1]); return { ...movie(x), genres: [{ id: 35, name: 'Comedy' }], similar: { results: M.map(movie) }, credits: { cast: [] }, ...((q.get('append_to_response') || '').includes('release_dates') ? { release_dates: rel(x[2]) } : {}) }; }
  if ((m = /^\/tv\/(\d+)$/.exec(path))) { const x = S.find((y) => y[0] === +m[1]); return { ...show(x), genres: x[2].map((id) => ({ id, name: '' })), similar: { results: S.map(show) }, credits: { cast: [] }, seasons: [] }; }
  if (/^\/person\//.test(path)) return { id: 9, name: 'Some Actor', known_for_department: 'Acting', combined_credits: { cast: [...M.map(movie), ...S.map(show)], crew: [] } };
  return { results: [...M.map(movie), ...S.map(show)] }; // trending, popular, now playing, search
}
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const fails = [];
const check = (name, ok, info) => { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || info === undefined ? '' : ': ' + JSON.stringify(info).slice(0, 300))); if (!ok) fails.push(name); };
async function open(profile, init = {}, relay) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => check('no page errors', false, String(e)));
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === '127.0.0.1') return r.continue();
    if (u.hostname === 'api.themoviedb.org') return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify(answer(u)) });
    if (relay && u.pathname.endsWith('/resume')) return relay(r);
    return r.fulfill({ status: 404, headers: CORS, body: '{}' });
  });
  await p.goto(B);
  await p.evaluate(({ profile, init }) => { localStorage.clear(); localStorage.setItem('mcdtv_web_profile', profile); localStorage.setItem('mcdtv_web_init', JSON.stringify({ tmdb_key: 'x', origin_filter: 'all', ...init })); }, { profile, init });
  await p.goto(B + '#/browse'); await p.reload();
  return { ctx, p };
}
const names = (p) => p.evaluate(() => [...document.querySelectorAll('#view .cap, main .cap, .card .cap')].map((e) => e.textContent));

const PAGES = ['#/', '#/browse', '#/browse/trending', '#/browse/popular?type=movie', '#/browse/popular?type=tv', '#/browse/new?type=movie', '#/browse/new?type=tv', '#/browse/top?type=movie', '#/browse/top?type=tv',
  '#/browse/genre?type=movie&v=35', '#/browse/genre?type=movie&v=27', '#/browse/genre?type=tv&v=80', '#/browse/year?type=movie&v=2020', '#/browse/year?type=tv&v=2020', '#/browse/lang?type=movie&v=en', '#/browse/lang?type=tv&v=en',
  '#/browse/service?type=movie&v=8', '#/browse/service?type=tv&v=8', '#/browse/truecrime', '#/search', '#/search?q=film', '#/person/9', '#/title/movie/1', '#/title/tv/11'];
{
  const { ctx, p } = await open('p3');
  for (const h of PAGES) {
    await p.goto(B + h); await p.waitForTimeout(900);
    const n = await names(p), bad = n.filter((x) => /^Bad/.test(x));
    check(`Kids ${h}: nothing outside the rule`, !bad.length, bad);
    check(`Kids ${h}: something to show`, n.some((x) => /^Good/.test(x)), n);
  }
  for (const [h, name] of [['#/title/movie/2', 'R'], ['#/title/movie/3', 'unrated'], ['#/title/movie/4', 'PG-13'], ['#/title/tv/12', 'adult cartoon']]) {
    await p.goto(B + h); await p.waitForTimeout(700);
    const t = await p.evaluate(() => document.body.innerText);
    check(`Kids: a direct link to ${name} does not open`, /not on the Kids profile/.test(t) && !/Play here/i.test(t), t.slice(0, 200));
  }
  await p.goto(B + '#/browse'); await p.waitForTimeout(600);
  const chips = await p.$$eval('a.chip', (a) => a.map((x) => x.textContent));
  check('Kids Browse: no Horror, Crime, Thriller or War', !chips.some((c) => /Horror|Crime|Thriller|War/.test(c)), chips);
  await ctx.close();
}
{
  const { ctx, p } = await open('p1');
  await p.goto(B + '#/browse/trending'); await p.waitForTimeout(900);
  const n = await names(p);
  check('Dad still gets every title', n.includes('Bad R Comedy') && n.includes('Bad Crime Show'), n);
  await p.goto(B + '#/title/movie/2'); await p.waitForTimeout(700);
  check('Dad can open an R title', /Play here/i.test(await p.evaluate(() => document.body.innerText)));
  await ctx.close();
}
const LH = { m3u_url: 'http://127.0.0.1:8781/get.php?username=lh&password=p&type=m3u_plus' };
{
  const { ctx, p } = await open('p3', LH);
  await p.goto(B + '#/live'); await p.waitForSelector('#lvHome', { timeout: 60000 }).catch(() => {});
  const r = await p.evaluate(async () => { const g = LV.homeNow(); return { rows: g ? 1 : 0, all: document.querySelector('[data-sec="All"]')?.textContent || '', text: document.querySelector('#lvAZ')?.innerText.slice(0, 4000) || '' }; });
  check("Kids Live TV: kids' channels show", /Nick|Disney|Cartoon|PBS/i.test(r.text), r);
  await p.fill('#lvQ', 'fox news'); await p.waitForTimeout(700);
  check('Kids Live TV: search finds no news channel', !/FOX NEWS/i.test(await p.$eval('#lvGrid', (e) => e.innerText)), await p.$eval('#lvGrid', (e) => e.innerText.slice(0, 200)));
  await p.evaluate(() => setProfile('p1')); await p.goto(B + '#/browse'); await p.goto(B + '#/live'); await p.waitForTimeout(6000);
  await p.fill('#lvQ', 'fox news'); await p.waitForTimeout(700);
  check('Back on Dad: every channel is there again', /FOX NEWS/i.test(await p.$eval('#lvGrid', (e) => e.innerText)));
  await ctx.close();
}
// ---- Favorites. The page's own RC does the encryption; the relay below only keeps what it is given.
{
  let row = null, down = false; const writes = [];
  const relay = async (r) => {
    if (r.request().method() === 'POST') { const j = JSON.parse(r.request().postData()); if (j.t && j.k) { row = { [j.k]: { t: j.t, v: j.v } }; writes.push(j.t); } return r.fulfill({ status: 200, headers: CORS, body: '{}' }); }
    if (down) return r.fulfill({ status: 503, headers: CORS, body: '{}' });
    return r.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ e: row || {} }) });
  };
  const key = Buffer.alloc(32, 7).toString('base64url');
  const { ctx, p } = await open('p1', { house: 'abcdefghijklmnopqrstuv.' + key, m3u_url: 'http://127.0.0.1:8781/get.php?username=u&password=p&type=m3u_plus', live_favorites: [] }, relay);
  await p.goto(B + '#/live'); await p.waitForTimeout(2500);
  check('Favorites test: this phone has a house', await p.evaluate(() => RC.ready()));
  const shared = () => p.evaluate(async () => { const f = await RC.favGet('p1'); return f && f.ids.slice().sort(); });
  await p.evaluate(() => RC.favPut(['1', '2', '99'], 'p1')); // what the TVs saved; this phone has not seen 99
  writes.length = 0; down = true;
  await p.evaluate(() => LV.fav(4)); await p.waitForTimeout(500);
  check('A star while the shared list cannot be read writes nothing', writes.length === 0, writes);
  down = false;
  const five = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('mcdtv_web_fav_todo@p1') || '{}')));
  check('The star waits on this phone', five.length === 1, five);
  await p.goto(B + '#/browse'); await p.goto(B + '#/live'); await p.waitForTimeout(1500);
  check("It is sent later, and nobody's channel is lost", JSON.stringify(await shared()) === JSON.stringify(['1', '2', '99', ...five].sort()), await shared());
  await p.evaluate(() => { LV.fav(5); LV.fav(6); LV.fav(5); LV.fav(7); }); await p.waitForTimeout(1200); // quick taps, one of them twice
  const s = await shared();
  check('Quick stars all count, a double tap undoes itself', s.length === 6 && s.includes('99'), s);
  check('Nothing is left waiting', await p.evaluate(() => localStorage.getItem('mcdtv_web_fav_todo@p1')) === '{}');
  await ctx.close();
}
await b.close();
console.log('FAILS', fails.length); fails.forEach((f) => console.log(' - ' + f));
process.exit(fails.length ? 1 : 0);
