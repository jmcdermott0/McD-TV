// Live TV on the phone and web app, scored: what a great Live TV does and the ways real people break it (bad Wi-Fi,
// a provider that refuses or stalls, double taps, a refresh, two tabs, leaving and coming back).
// The provider, the relay and the streams are answered here, so every fault is exact. Each check has its own browser.
// Two paths: "here" (the provider lets browsers in, channels play in the page) and "app" (the provider refuses
// browsers, so the list comes through the relay and channels open in VLC).
// Run: bash tools/webtest/mkstreams.sh; python3 tools/webtest/srv.py & node tools/webtest/live-qa.mjs [part of a name]
//   CHROME_PATH: optional Chromium binary. RUNS=3 repeats the list; a check passes only when every run passes.
//   OUT=file.json writes the result. EXPECT=n fails the run when fewer than n checks pass (default: all).
import { chromium } from 'playwright';
import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';

const P = 'http://127.0.0.1:' + (process.env.PORT || 8781), B = P + '/index.html';
const HLS = fs.readFileSync(new URL('./node_modules/hls.js/dist/hls.min.js', import.meta.url));
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Jarvis-UA', 'Cache-Control': 'no-store' };
const CATS = { 1: 'US| SPORTS', 2: 'US| NEWS', 3: 'US| ENTERTAINMENT', 4: 'US| KIDS', 5: 'US| MOVIES' };
const CHANNELS = [[1, 'US| ESPN HD', 1], [2, 'US| FOX SPORTS 1 HD', 1], [3, 'US| CNN HD', 2], [4, 'US| FOX NEWS HD', 2], [5, 'US| AMC HD', 3], [6, 'US| A&E HD', 3],
  [7, 'US| NICKELODEON HD', 4], [8, 'US| HBO HD', 5], [9, 'US| THE WEATHER CHANNEL', 2], [10, 'US| NFL REDZONE', 1]];
const b64 = (t) => Buffer.from(t).toString('base64');
const mine = new AsyncLocalStorage(); // the browsers a check opened, closed when it ends
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });

/** A provider, relay and network whose every fault is set by the check. */
function lab(over = {}) {
  return { list: 'ok', delay: 0, relay: 'ok', net: true, guide: 'ok', dead: new Set(), drop: false, channels: CHANNELS, m3u: null, listHits: 0, relayHits: 0, plays: [], favs: null, title: (sid) => 'Show on ' + sid, ...over };
}
function provider(L, u) {
  const q = u.searchParams, a = q.get('action') || '';
  if (u.pathname.endsWith('get.php')) return L.m3u != null ? { body: L.m3u } : { status: 403, body: 'no' };
  if (!u.pathname.endsWith('player_api.php')) return null;
  if (a === 'get_simple_data_table' || a === 'get_short_epg') {
    if (L.guide !== 'ok') return { status: 500, body: 'x' };
    const now = Math.floor((L.clock ? L.clock() : Date.now()) / 1000), s = now - 1200, id = q.get('stream_id');
    const one = (t, x, y) => ({ title: b64(t), description: b64(''), start_timestamp: String(x), stop_timestamp: String(y) });
    return { body: JSON.stringify({ epg_listings: L.programmes ? L.programmes(id, now, one) : [one(L.title(id), s, s + 3600), one('Later on ' + id, s + 3600, s + 7200)] }) };
  }
  if (L.m3u != null) return { status: 404, body: '' };
  if (L.list === 'html') return { body: '<html>Blocked</html>' };
  if (L.list === 'refuse') return { status: 403, body: 'no' };
  if (a === '') return { body: JSON.stringify({ user_info: L.list === 'badlogin' ? { auth: 0 } : { auth: 1, status: 'Active', allowed_output_formats: ['m3u8', 'ts'] } }) };
  if (a === 'get_live_categories') return { body: JSON.stringify(Object.entries(CATS).map(([category_id, category_name]) => ({ category_id, category_name }))) };
  if (a === 'get_live_streams') { L.listHits++; return { body: JSON.stringify(L.list === 'empty' ? [] : L.channels.map(([stream_id, name, c]) => ({ stream_id, name, category_id: String(c), stream_icon: '', epg_channel_id: 'g' + stream_id }))) }; }
  return { body: '{}' };
}
/** A browser on [L]. [app]: the provider refuses browsers and the relay answers, as on J's phone. */
async function phone(L, { app = false, profile = 'p1', init = {}, ls = {}, hash = '#/live', mobile = true, clock = 0, ua } = {}) {
  const ctx = await chrome.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: mobile, serviceWorkers: 'block', permissions: [], ...(ua ? { userAgent: ua } : {}) });
  mine.getStore()?.push(ctx);
  if (clock) await ctx.clock.install({ time: clock });
  const errors = [];
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url()), h = u.hostname;
    const send = (x) => r.fulfill({ status: x.status || 200, headers: { ...CORS, ...(x.headers || {}) }, contentType: x.type || 'text/plain', body: x.body }).catch(() => {});
    const own = h === '127.0.0.1' && !/player_api\.php|get\.php|^\/live\/|^\/qf\//.test(u.pathname);
    if (own) return r.continue().catch(() => {}); // the app itself: a phone keeps it (service worker)
    if (!L.net) return r.abort('internetdisconnected').catch(() => {});
    if (h === 'site.api.espn.com' && L.espn) return send({ type: 'application/json', body: JSON.stringify({ events: u.pathname.includes('/nfl/') ? L.espn() : [] }) });
    if (h === 'cdn.jsdelivr.net' && u.pathname.includes('/hls.js@')) return send({ type: 'application/javascript', body: HLS });
    if (u.pathname.endsWith('/iptv') && u.searchParams.get('u')) {
      L.relayHits++;
      if (L.delay) await sleep(L.delay);
      if (L.relay !== 'ok') return send({ status: 502, body: '' });
      const x = provider(L, new URL(u.searchParams.get('u')));
      return send({ ...x, headers: { 'X-Jarvis-UA': 'VLC/3' } });
    }
    if (u.pathname.endsWith('/resume') && L.favRelay) return L.favRelay(r, send);
    if (/^\/live\/lab\//.test(u.pathname)) {
      const sid = u.pathname.split('/').pop().split('.')[0];
      if (ua) { L.plays.push(u.pathname); return send({ type: 'text/html', body: 'video' }); } // Apple's player takes the whole screen
      if (app || L.dead.has(sid) || L.drop) return send({ status: L.dead.has(sid) ? 403 : 503, body: '' });
      L.plays.push(sid);
      const t = await (await fetch(P + '/qf/fhd/live.m3u8')).text();
      return send({ type: 'application/vnd.apple.mpegurl', body: t });
    }
    if (/^\/qf\//.test(u.pathname)) return L.drop ? r.abort().catch(() => {}) : r.continue().catch(() => {});
    if (/player_api\.php|get\.php/.test(u.pathname)) {
      if (app && !/get_simple/.test(u.search)) return send({ status: 403, body: '' });
      if (app) return send({ status: 403, body: '' });
      if (L.delay) await sleep(L.delay);
      const x = provider(L, u); return send(x || { status: 404, body: '' });
    }
    return send({ status: 404, body: '{}' });
  });
  const open = async (h = hash) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.addInitScript(() => {
      window.__apps = [];
      try { navigation.addEventListener('navigate', (e) => { if (!/^https?:/.test(e.destination.url)) window.__apps.push(e.destination.url); }); } catch {}
    });
    await p.goto(B + h);
    return p;
  };
  const p = await ctx.newPage();
  await p.goto(B);
  await p.evaluate(({ profile, init, ls, P }) => {
    localStorage.clear(); localStorage.setItem('mcdtv_web_profile', profile);
    localStorage.setItem('mcdtv_web_init', JSON.stringify({ tmdb_key: 'x', m3u_url: P + '/get.php?username=lab&password=p&type=m3u_plus', ...init }));
    for (const [k, v] of Object.entries(ls)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, { profile, init, ls, P });
  await p.close();
  return { ctx, open, errors, p: await open() };
}
const text = (p) => p.evaluate(() => document.querySelector('#view')?.innerText || document.body.innerText);
const ready = (p, ms = 15000) => p.waitForSelector('#lvHome, #lvGrid .lv-row', { timeout: ms }).then(() => true, () => false);
const until = async (f, ms = 8000, every = 150) => { const t = Date.now(); for (;;) { let v; try { v = await f(); } catch { v = false; } if (v) return v; if (Date.now() - t > ms) return false; await sleep(every); } };
const rows = (p) => p.$$eval('#lvGrid .lv-row .lv-nm b', (a) => a.map((x) => x.textContent));
const find = async (p, q) => { await p.fill('#lvQ', q); await sleep(450); return rows(p); };
const tap = (p, name) => p.locator('#lvGrid .lv-row', { hasText: name }).first().click();
const vid = (p) => p.evaluate(() => { const v = document.querySelector('#lvVid'); return v ? { t: v.currentTime, paused: v.paused, ready: v.readyState } : null; });
const moving = async (p, ms = 15000) => until(async () => { const a = await vid(p); if (!a) return false; await sleep(700); const b = await vid(p); return b && !b.paused && b.t > a.t + 0.2; }, ms);
const btn = (p, rx) => p.locator('#lvPlayer').getByRole('button', { name: rx });
const heading = (p) => p.evaluate(() => document.querySelector('#lvPlayer .pl-title')?.innerText || '');
const sec = (p, name) => p.locator('#lvChips .chip', { hasText: name }).first().click();
const apps = (p) => p.evaluate(() => window.__apps);

// ---------------------------------------------------------------- the list
const LIST = [];
const it = (area, name, f) => LIST.push({ area, name, f });

// Getting the channel list
it('list', 'channels show on a first visit', async () => { const x = await phone(lab()); return (await ready(x.p)) && (await find(x.p, 'espn')).length === 1; });
it('list', 'a provider that blocks browsers still lists its channels', async () => { const x = await phone(lab(), { app: true }); return (await ready(x.p)) && (await find(x.p, 'espn')).length === 1; });
it('list', 'a second visit shows channels at once, while the provider is still slow', async () => {
  const L = lab(), x = await phone(L, { app: true }); if (!(await ready(x.p))) return false; await sleep(1200);
  L.delay = 12000; const p = await x.open(); await x.p.close(); return ready(p, 3000);
});
it('list', 'the last good list stays when the provider is down', async () => {
  const L = lab(), x = await phone(L, { app: true }); if (!(await ready(x.p))) return false; await sleep(1200);
  L.relay = 'down'; const p = await x.open(); await x.p.close(); return (await ready(p, 12000)) && (await find(p, 'cnn')).length === 1;
});
it('list', 'an empty answer does not replace a good list', async () => {
  const L = lab(), x = await phone(L, { app: true }); if (!(await ready(x.p))) return false; await sleep(1200);
  L.list = 'empty'; const p = await x.open(); await x.p.close(); return (await ready(p, 12000)) && (await find(p, 'cnn')).length === 1;
});
it('list', 'new channels from the provider arrive without a second visit', async () => {
  const L = lab(), x = await phone(L, { app: true }); if (!(await ready(x.p))) return false; await sleep(1200);
  L.channels = [...CHANNELS, [77, 'US| BRAND NEW NEWS', 2]]; const p = await x.open(); await x.p.close(); await ready(p);
  await p.fill('#lvQ', 'brand new'); return !!(await until(async () => (await rows(p)).length === 1, 9000));
});
it('list', 'a saved list belongs to one playlist: a new link never shows the old one', async () => {
  const L = lab(), x = await phone(L, { app: true }); if (!(await ready(x.p))) return false; await sleep(1200);
  await x.p.evaluate(() => { const o = JSON.parse(localStorage.getItem('mcdtv_web_init')); o.m3u_url = o.m3u_url.replace('username=lab', 'username=other'); localStorage.setItem('mcdtv_web_init', JSON.stringify(o)); });
  L.relay = 'down'; const p = await x.open(); await x.p.close(); await sleep(4000); return !(await p.$('#lvHome, .lv-row'));
});
it('list', 'the playlist link is not written anywhere new on the phone', async () => {
  const x = await phone(lab(), { app: true }); if (!(await ready(x.p))) return false; await sleep(1500);
  return x.p.evaluate(async () => {
    const bad = (s) => /password=|\/live\/[^/]+\/[^/]+\/\d/.test(s);
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== 'mcdtv_web_init' && k !== 'mcdtv_web_lists' && bad(localStorage.getItem(k))) return false; }
    for (const d of (await indexedDB.databases())) {
      const db = await new Promise((r, j) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); q.onerror = j; });
      for (const s of db.objectStoreNames) { const all = await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); }); if (bad(JSON.stringify(all))) return false; }
    }
    for (const c of await caches.keys()) for (const r of await (await caches.open(c)).keys()) if (bad(r.url)) return false;
    return true;
  });
});
it('list', 'a list that fails to load can be tried again and then works', async () => {
  const L = lab({ relay: 'down' }), x = await phone(L, { app: true }); await x.p.waitForSelector('[data-act="liveretry"]', { timeout: 15000 });
  L.relay = 'ok'; await x.p.click('[data-act="liveretry"]'); return ready(x.p);
});
it('list', 'the list loads by itself when the connection comes back', async () => {
  const L = lab({ net: false }), x = await phone(L, { app: true }); await x.p.waitForSelector('[data-act="liveretry"]', { timeout: 15000 });
  await x.ctx.setOffline(true); await sleep(200); L.net = true; await x.ctx.setOffline(false); return ready(x.p, 8000);
});
it('list', 'with no connection the page says so, and does not blame the provider', async () => {
  const L = lab({ net: false }), x = await phone(L, { app: true }); await x.ctx.setOffline(true); await x.p.waitForSelector('[data-act="liveretry"]', { timeout: 15000 });
  const p = x.p; await p.evaluate(() => LV.reset()); await p.evaluate(() => route()); await p.waitForSelector('[data-act="liveretry"]', { timeout: 15000 });
  const t = await text(p); return /internet|offline|connection/i.test(t) && !/blocks web browsers/i.test(t);
});
it('list', 'a wrong password is named', async () => { const x = await phone(lab({ list: 'badlogin' }), { app: true }); return !!(await until(async () => /username or password/i.test(await text(x.p)), 12000)); });
it('list', 'tapping Try again five times asks the provider once', async () => {
  const L = lab({ relay: 'down' }), x = await phone(L, { app: true }); await x.p.waitForSelector('[data-act="liveretry"]', { timeout: 15000 });
  L.relay = 'ok'; L.delay = 600; L.listHits = 0;
  await x.p.evaluate(() => { const b = document.querySelector('[data-act="liveretry"]'); for (let i = 0; i < 5; i++) b.click(); });
  return (await ready(x.p)) && (await sleep(1500), L.listHits === 1);
});
it('list', 'a comma inside a channel name is kept', async () => {
  const x = await phone(lab({ m3u: '#EXTM3U\n#EXTINF:-1 tvg-id="" group-title="US| MOVIES",Lights, Camera, Movies\n' + P + '/live/lab/p/31.m3u8\n' }));
  return (await ready(x.p)) && (await find(x.p, 'movies')).some((n) => /lights, camera/i.test(n));
});
it('list', 'one broken entry does not lose the rest', async () => {
  const L = lab({ channels: [...CHANNELS, [null, null, 1], ['', 'X', 9]] }), x = await phone(L); return (await ready(x.p)) && (await find(x.p, 'espn')).length === 1 && !x.errors.length;
});

// Finding a channel
it('find', 'search ignores punctuation and word order', async () => { const x = await phone(lab()); await ready(x.p); return (await find(x.p, 'news fox')).length === 1 && (await find(x.p, 'a and e')).length === 1; });
it('find', 'search finds a channel typed without spaces', async () => { const x = await phone(lab()); await ready(x.p); return (await find(x.p, 'foxnews')).length === 1 && (await find(x.p, 'red zone')).length === 1; });
it('find', 'search finds what is on now', async () => {
  const x = await phone(lab({ title: (s) => (s === '5' ? 'The Walking Dead' : 'Show on ' + s) })); await ready(x.p); await sleep(2500);
  const r = await find(x.p, 'walking dead'); return r.length === 1 && /AMC/i.test(r[0]);
});
it('find', 'a search with no match says so and clears', async () => { const x = await phone(lab()); await ready(x.p); const n = await find(x.p, 'zzzz'); const t = await text(x.p); await x.p.fill('#lvQ', ''); await sleep(450); return n.length === 0 && /no channels match/i.test(t) && !!(await x.p.$('#lvHome')); });
it('find', 'the search is still there after leaving the page and coming back', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await x.p.evaluate(() => { location.hash = '#/browse'; }); await sleep(500); await x.p.goBack(); await sleep(800);
  return (await x.p.inputValue('#lvQ')) === 'cnn' && (await rows(x.p)).length === 1;
});
it('find', 'Recent keeps channels after a refresh, newest first', async () => {
  const x = await phone(lab()); await ready(x.p);
  for (const n of ['cnn', 'amc']) { await find(x.p, n); await tap(x.p, n.toUpperCase()); await sleep(500); await x.p.click('#lvBack'); }
  await x.p.reload(); await ready(x.p); await sec(x.p, 'Recent'); await sleep(300); const r = await rows(x.p); return /AMC/.test(r[0]) && /CNN/.test(r[1]) && r.length === 2;
});
it('find', 'the Recent button appears right after the first channel is watched', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await sleep(500); await x.p.click('#lvBack'); await sleep(300);
  return (await x.p.locator('#lvChips .chip', { hasText: 'Recent' }).count()) === 1;
});
it('find', 'What\'s on offers the last channels watched', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await sleep(500); await x.p.click('#lvBack'); await x.p.reload(); await ready(x.p); await sleep(400);
  return x.p.evaluate(() => { const r = document.querySelector('[data-row="recent"]'); return !!r && /CNN/i.test(r.innerText); });
});

// Favorites
it('favorites', 'a star shows at once and stays after a refresh', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await x.p.click('#lvGrid [data-act="livefav"]'); await sleep(250); const on = !!(await x.p.$('#lvGrid .lv-star.on'));
  await x.p.reload(); await ready(x.p); await sec(x.p, 'Favorites'); await sleep(300); return on && (await rows(x.p)).length === 1;
});
it('favorites', 'a fast double tap on the star never leaves it half done', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn');
  await x.p.evaluate(() => { document.querySelector('#lvGrid [data-act="livefav"]').click(); document.querySelector('#lvGrid [data-act="livefav"]').click(); }); await sleep(400);
  const on = !!(await x.p.$('#lvGrid .lv-star.on')); await x.p.reload(); await ready(x.p); await sec(x.p, 'Favorites'); await sleep(300); return (await rows(x.p)).length === (on ? 1 : 0) && !on;
});
it('favorites', 'tapping a star never starts the channel', async () => { const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await x.p.click('#lvGrid [data-act="livefav"]'); await sleep(500); return !(await x.p.$('#lvPlayer')); });
it('favorites', 'stars set in two tabs are both kept', async () => {
  const x = await phone(lab()); await ready(x.p); const q = await x.open(); await ready(q);
  await find(x.p, 'cnn'); await x.p.click('#lvGrid [data-act="livefav"]'); await sleep(300); await find(q, 'amc'); await q.click('#lvGrid [data-act="livefav"]'); await sleep(300);
  await q.reload(); await ready(q); await sec(q, 'Favorites'); await sleep(300); return (await rows(q)).length === 2;
});
it('favorites', 'a star set in one tab shows in the other', async () => {
  const x = await phone(lab()); await ready(x.p); const q = await x.open(); await ready(q); await sec(q, 'Favorites');
  await find(x.p, 'cnn'); await x.p.click('#lvGrid [data-act="livefav"]'); return !!(await until(async () => (await rows(q)).length === 1, 4000));
});
it('favorites', 'a favorite can be starred from the player', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await x.p.waitForSelector('#lvPlayer');
  await btn(x.p, /favorites/i).first().click({ timeout: 2000 }); await x.p.click('#lvBack'); await sec(x.p, 'Favorites'); await sleep(300); return (await rows(x.p)).length === 1;
});

// The guide
it('guide', 'rows show what is on now and next', async () => { const x = await phone(lab(), { mobile: false }); await ready(x.p); await find(x.p, 'cnn'); return !!(await until(async () => /Show on 3[\s\S]*Later on 3/.test(await text(x.p)))); });
it('guide', 'a guide that fails is asked again, and the channel still plays', async () => {
  const L = lab({ guide: 'down' }), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await sleep(1500); L.guide = 'ok'; const t = await text(x.p); await tap(x.p, 'CNN');
  return !/undefined|NaN/.test(t) && !!(await moving(x.p));
});
it('guide', 'a row moves to the next show by itself when one ends', async () => {
  const L = lab({ programmes: (id, now, one) => [one('Old Show', L.t0 - 600, L.t0 + 14), one('New Show', L.t0 + 14, L.t0 + 4000)] }); L.t0 = Math.floor(Date.now() / 1000);
  const x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); const now = () => x.p.$eval('#lvGrid .lv-row .lv-now .t', (e) => e.textContent).catch(() => '');
  if (!(await until(async () => /Old Show/.test(await now()), 8000))) return false; return !!(await until(async () => /New Show/.test(await now()), 50000, 500));
});

// Watching in the page
it('watch', 'a channel plays after one tap', async () => { const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); return moving(x.p); });
it('watch', 'the player says what is on', async () => { const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await until(async () => /Show on 3/.test(await text(x.p))); await tap(x.p, 'CNN'); return !!(await until(async () => /Show on 3/.test(await heading(x.p)), 4000)); });
it('watch', 'next and previous channel work without leaving the player', async () => {
  const x = await phone(lab()); await ready(x.p); await sec(x.p, "What's on"); await find(x.p, 'us|'); const r = await rows(x.p); await tap(x.p, r[1]); await moving(x.p);
  await btn(x.p, /next channel/i).click({ timeout: 2000 }); const a = await until(async () => (await heading(x.p)).includes(r[2]), 4000); const m = await moving(x.p);
  await btn(x.p, /previous channel/i).click({ timeout: 2000 }); const c = await until(async () => (await heading(x.p)).includes(r[1]), 4000); return !!(a && m && c);
});
it('watch', 'flipping fast through five channels opens only the last one', async () => {
  const L = lab(), x = await phone(L); await ready(x.p); await find(x.p, 'us|'); const r = await rows(x.p); await tap(x.p, r[0]); await moving(x.p); L.plays.length = 0;
  const n = btn(x.p, /next channel/i); await n.waitFor({ timeout: 2000 }); await n.evaluate(async (b) => { for (let i = 0; i < 5; i++) { b.click(); await new Promise((r) => setTimeout(r, 120)); } }); await sleep(2500);
  return new Set(L.plays).size <= 2 && (await heading(x.p)).includes(r[5]) && (await x.p.locator('video').count()) === 1 && !!(await moving(x.p));
});
it('watch', 'the arrow keys change the channel and Escape closes the player', async () => {
  const x = await phone(lab(), { mobile: false }); await ready(x.p); await find(x.p, 'us|'); const r = await rows(x.p); await tap(x.p, r[1]); await moving(x.p);
  await x.p.keyboard.press('ArrowDown'); const a = await until(async () => (await heading(x.p)).includes(r[2]), 3000); await x.p.keyboard.press('Escape'); await sleep(300); return !!a && !(await x.p.$('#lvPlayer'));
});
it('watch', 'the phone\'s Back closes the player and stays on Live TV', async () => {
  const x = await phone(lab(), { hash: '#/browse' }); await x.p.evaluate(() => { location.hash = '#/live'; }); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await moving(x.p);
  await x.p.goBack().catch(() => {}); await sleep(500); return !(await x.p.$('#lvPlayer')) && (await x.p.evaluate(() => location.hash)) === '#/live' && (await rows(x.p)).length === 1;
});
it('watch', 'closing the player keeps the list where it was', async () => {
  const many = Array.from({ length: 60 }, (_, i) => [100 + i, `US| CHANNEL ${100 + i}`, 3]), x = await phone(lab({ channels: many })); await ready(x.p); await find(x.p, 'channel');
  await x.p.locator('#lvGrid .lv-row').nth(30).scrollIntoViewIfNeeded(); await x.p.locator('#lvGrid .lv-row').nth(30).click(); await sleep(600); const y = await x.p.evaluate(() => scrollY); await x.p.click('#lvBack'); await sleep(300);
  return y > 300 && Math.abs((await x.p.evaluate(() => scrollY)) - y) < 60;
});
it('watch', 'a double tap on a channel opens one player', async () => {
  const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await x.p.evaluate(() => { const r = document.querySelector('#lvGrid .lv-row'); r.click(); r.click(); });
  return !!(await moving(x.p)) && (await x.p.locator('.lv-player').count()) === 1 && (await x.p.locator('video').count()) === 1;
});
it('watch', 'nothing keeps playing or loading after the player closes', async () => {
  const L = lab(), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await moving(x.p); await x.p.click('#lvBack'); await sleep(1500); L.plays.length = 0; await sleep(5000); return !L.plays.length;
});
it('watch', 'leaving Live TV closes the player', async () => { const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await moving(x.p); await x.p.evaluate(() => { location.hash = '#/browse'; }); await sleep(600); return !(await x.p.$('#lvPlayer')); });

// When the stream breaks
it('breaks', 'a 45 second drop recovers by itself', async () => {
  const L = lab(), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); if (!(await moving(x.p))) return false; L.drop = true; await sleep(45000); L.drop = false; return moving(x.p, 25000);
});
it('breaks', 'while it reconnects the player says so', async () => {
  const L = lab(), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); if (!(await moving(x.p))) return false; L.drop = true;
  return !!(await until(async () => /reconnect/i.test(await x.p.evaluate(() => document.querySelector('#lvPlayer')?.innerText || '')), 40000));
});
it('breaks', 'a dead channel says the channel is off, not that browsers can\'t play', async () => {
  const L = lab({ dead: new Set(['3']) }), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN');
  return !!(await until(async () => { const t = await x.p.evaluate(() => { const m = document.querySelector('#lvMsg'); return m && !m.classList.contains('hidden') ? m.innerText : ''; }); return t && !/web browser/i.test(t); }, 40000));
});
it('breaks', 'a dead channel offers Try again, and it works', async () => {
  const L = lab({ dead: new Set(['3']) }), x = await phone(L); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN');
  const b = btn(x.p, /try again/i); await b.waitFor({ timeout: 40000 }); L.dead.clear(); await b.click(); return moving(x.p);
});
it('breaks', 'when one feed is dead its other feed is tried', async () => {
  const L = lab({ channels: [[3, 'US| CNN HD', 2], [13, 'US| CNN FHD', 2], ...CHANNELS.filter((c) => c[0] !== 3)], dead: new Set(['3', '13']) }), x = await phone(L); await ready(x.p);
  await x.p.evaluate(() => { const d = document.querySelector('#lvAZ'); if (d && !d.open) d.querySelector('summary').click(); }); await sleep(500);
  const r = x.p.locator('#lvAZ .lv-row', { hasText: 'CNN' }).first(); const sid = await r.getAttribute('data-sid'); L.dead = new Set([sid]); await r.click(); return moving(x.p, 40000);
});

// Handing a channel to the player app
it('app', 'a tap opens VLC with this channel', async () => { const x = await phone(lab(), { app: true }); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await sleep(500); const a = await apps(x.p); return a.length === 1 && /vlc/i.test(a[0]) && /lab(%2F|\/)p(%2F|\/)3\.ts/.test(a[0]); });
it('app', 'a double tap opens VLC once', async () => { const x = await phone(lab(), { app: true }); await ready(x.p); await find(x.p, 'cnn'); await x.p.evaluate(() => { const r = document.querySelector('#lvGrid .lv-row'); r.click(); r.click(); }); await sleep(600); return (await apps(x.p)).length === 1; });
it('app', 'coming back from VLC keeps the page and its list', async () => { const x = await phone(lab(), { app: true }); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await sleep(600); return (await rows(x.p)).length === 1 && !x.errors.length; });
it('app', 'the guide shows on this path too', async () => { const x = await phone(lab(), { app: true }); await ready(x.p); await find(x.p, 'cnn'); return !!(await until(async () => /Show on 3/.test(await text(x.p)))); });

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1';
it('app', 'on an iPhone, Play here opens the channel itself as HLS, and Back returns to Live TV', async () => {
  const L = lab(), x = await phone(L, { app: true, ua: IPHONE }); await ready(x.p); await find(x.p, 'cnn'); await x.p.click('.lv-here'); await sleep(700); if (L.plays.join() !== '/live/lab/p/3.m3u8') return false;
  await x.p.goBack(); return ready(x.p);
});
it('app', 'on an iPhone set to play inside Jarvis, a tap on the row does that; elsewhere there is no such button', async () => {
  const L = lab(), x = await phone(L, { app: true, ua: IPHONE, ls: { mcdtv_web_here: '1' } }); await ready(x.p); await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await sleep(700);
  const y = await phone(lab(), { app: true }); await ready(y.p); await find(y.p, 'cnn'); return L.plays.join() === '/live/lab/p/3.m3u8' && !(await y.p.$('.lv-here'));
});
// Every feed of a game or network, listed under Apple's player: some feeds play there with sound and no picture
const TWO = { channels: [[3, 'US| CNN HEVC', 2], [13, 'US| CNN HD', 2], ...CHANNELS.filter((c) => c[0] !== 3)] };
const GAME = () => ({ ...TWO, channels: [...CHANNELS, [50, 'NFL 03: Eagles vs Cowboys 4K', 1], [51, 'NFL 04: Eagles vs Cowboys', 1]], espn: () => [nfl('in', 'Q2 5:00', NOON - 36e5, EAGLES(7), COWBOYS(3))] });
const sheet = (p) => p.evaluate(() => document.querySelector('#lvPick')?.innerText || '');
const team = (p) => p.locator('.lh-row[data-row="myteams"] .lh-tile:not([disabled])').first().click({ timeout: 15000 });
it('app', 'on an iPhone, a My Teams card asks where to play and lists every feed; VLC does not open by itself', async () => {
  const L = lab(GAME()), x = await phone(L, { app: true, ua: IPHONE, clock: NOON }); await ready(x.p); await team(x.p); await x.p.waitForSelector('#lvPick'); await sleep(400);
  const n = await x.p.locator('#lvPick .lv-pf').count(), first = await x.p.locator('#lvPick .lv-pf b').first().innerText();
  if ((await apps(x.p)).length || L.plays.length || n < 2 || /4K/.test(first)) return false;
  await x.p.locator('#lvPick [data-act="lvpickapp"]').first().click(); await sleep(400); return (await apps(x.p)).length === 1 && !L.plays.length;
});
it('app', 'on an iPhone, a Recently watched card asks too', async () => {
  const L = lab(), x = await phone(L, { app: true, ua: IPHONE, ls: { 'mcdtv_web_live_recent@p1': ['#3'] } }); await ready(x.p); await x.p.waitForSelector('.lh-row[data-row="recent"] .lh-tile');
  await x.p.locator('.lh-row[data-row="recent"] .lh-tile').first().click(); await sleep(400); return !!(await sheet(x.p)) && !(await apps(x.p)).length && !L.plays.length;
});
it('app', 'after a feed played here, the other feeds are waiting, also when the iPhone loads the page again', async () => {
  const L = lab(TWO), x = await phone(L, { app: true, ua: IPHONE }); await ready(x.p); await find(x.p, 'cnn'); await x.p.locator('.lv-row[data-sid="13"] .lv-here').click(); await sleep(700);
  if (L.plays.length !== 1) return false;
  await x.p.goBack(); await ready(x.p); await x.p.reload(); await ready(x.p); if (!(await until(async () => /Tried here/.test(await sheet(x.p)) && /no picture/i.test(await sheet(x.p))))) return false;
  await x.p.locator('#lvPick .lv-pf', { hasNotText: 'Tried here' }).first().locator('[data-act="lvpickhere"]').click(); await sleep(700);
  return new Set(L.plays).size === 2 && !x.errors.length;
});
it('app', 'the feed list closes with Close and when the page changes, and stays closed', async () => {
  const x = await phone(lab(GAME()), { app: true, ua: IPHONE, clock: NOON }); await ready(x.p); await team(x.p); await x.p.waitForSelector('#lvPick'); await x.p.click('[data-act="lvpickx"]'); if (await sheet(x.p)) return false;
  await team(x.p); await x.p.waitForSelector('#lvPick'); await x.p.evaluate(() => { location.hash = '#/settings'; }); await sleep(500); if (await sheet(x.p)) return false;
  await x.p.evaluate(() => { location.hash = '#/live'; }); await ready(x.p); await sleep(400); return !(await sheet(x.p));
});
it('app', 'the feed list keeps no playlist sign-in on the phone', async () => {
  const x = await phone(lab(GAME()), { app: true, ua: IPHONE, clock: NOON }); await ready(x.p); await team(x.p); await x.p.waitForSelector('#lvPick'); return x.p.evaluate(() => { const s = sessionStorage.getItem('mcdtv_here_feeds'); return !!s && !/https?:|lab\/p/.test(s); });
});
it('app', 'on an iPhone set to play inside Jarvis, a My Teams card plays at once, the feed most likely to show first', async () => {
  const L = lab(GAME()), x = await phone(L, { app: true, ua: IPHONE, clock: NOON, ls: { mcdtv_web_here: '1' } }); await ready(x.p); await team(x.p); await sleep(800); return L.plays.length === 1 && !/\/50\./.test(L.plays[0]);
});
it('app', 'a feed marked No picture is remembered: it goes last, and a tap set to play here opens VLC for it; Undo works', async () => {
  const L = lab(TWO), x = await phone(L, { app: true, ua: IPHONE, ls: { mcdtv_web_here: '1' } }), row = () => x.p.locator('.lv-row[data-sid="13"] .lv-logo').click(), last = () => x.p.locator('#lvPick .lv-pf').last().innerText();
  await ready(x.p); await find(x.p, 'cnn'); await row(); await sleep(700); if (L.plays.length !== 1) return false;
  await x.p.goBack(); await ready(x.p); await x.p.click('[data-act="lvpickdark"]'); if (!(await until(async () => /No picture here/i.test(await last())))) return false;
  await x.p.click('[data-act="lvpickx"]'); await x.p.reload(); await ready(x.p); await sleep(2100); await find(x.p, 'cnn'); await row(); await sleep(600);
  if (L.plays.length !== 1 || (await apps(x.p)).length !== 1) return false;
  // By script: this Chrome sends no taps while its "open VLC?" prompt waits.
  await x.p.evaluate(() => document.querySelector('.lv-row[data-sid="3"]').click()); await sleep(700); await x.p.goBack(); await ready(x.p); await x.p.waitForSelector('#lvPick');
  if (!/No picture here/i.test(await last())) return false;
  await x.p.evaluate(() => [...document.querySelectorAll('[data-act="lvpickdark"]')].pop().click()); await sleep(300);
  return (await x.p.evaluate(() => localStorage.getItem('mcdtv_web_here_dark'))) === '[]' && !x.errors.length;
});
it('app', 'Play here on a 4K feed, also in small raised letters, lists the feeds instead, the plain one first', async () => {
  const L = lab({ channels: [[3, 'US| CNN \u2074\u1d37', 2], [13, 'US| CNN HD', 2], ...CHANNELS.filter((c) => c[0] !== 3)] }), x = await phone(L, { app: true, ua: IPHONE }); await ready(x.p); await find(x.p, 'cnn');
  await x.p.locator('.lv-row[data-sid="3"] .lv-here').click(); await x.p.waitForSelector('#lvPick'); await sleep(300);
  return !L.plays.length && /HD/.test(await x.p.locator('#lvPick .lv-pf b').first().innerText());
});
it('page', 'a game with no set time says TBD, and a live game is marked in red', async () => {
  const e = nfl('pre', 'TBD', NOON + 5 * 36e5, EAGLES(0), COWBOYS(0)); e.competitions[0].timeValid = false; const live = nfl('in', 'Q2 5:00', NOON - 36e5, ['New York', 'Giants', 'NYG', 3], ['Dallas', 'Rams', 'LAR', 7]);
  const x = await phone(lab({ espn: () => [e, live] }), { clock: NOON }); await ready(x.p); await sec(x.p, 'NFL'); await x.p.waitForSelector('.gm-card');
  const t = await x.p.locator('.gm-card', { hasText: 'Eagles' }).innerText(), red = await x.p.$eval('.gm-live', (n) => getComputedStyle(n).color.match(/\d+/g).map(Number)); return /TBD/.test(t) && !/\d:\d\d/.test(t) && red[0] > 200 && red[2] < 150;
});
// The page as a whole
it('page', 'no script errors through a normal visit', async () => { const x = await phone(lab()); await ready(x.p); for (const s of ['Favorites', "What's on"]) { await sec(x.p, s); await sleep(200); } await find(x.p, 'cnn'); await tap(x.p, 'CNN'); await moving(x.p); await x.p.click('#lvBack'); return !x.errors.length; });
it('page', 'nothing is wider than a phone', async () => { const x = await phone(lab(), { app: true }); await ready(x.p); await sleep(500); return x.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); });
it('page', 'a row scrolled sideways stays there while guides arrive', async () => {
  const many = Array.from({ length: 30 }, (_, i) => [200 + i, ['US| ESPN', 'US| CNN', 'US| FOX NEWS', 'US| AMC', 'US| HBO', 'US| TNT', 'US| TBS', 'US| FX', 'US| HGTV', 'US| TLC'][i % 10] + (i > 9 ? ' ' + i : ''), 3]);
  const L = lab({ channels: many }), x = await phone(L); await ready(x.p); if (!(await until(() => x.p.evaluate(() => [...document.querySelectorAll('.lh-strip')].some((e) => e.scrollWidth > e.clientWidth + 100)), 15000))) return false;
  await sleep(1500); const y = await x.p.evaluate(() => { const e = [...document.querySelectorAll('.lh-strip')].find((s) => s.scrollWidth > s.clientWidth + 100); window.__row = e.closest('[data-row]').dataset.row; e.scrollLeft = e.children[1].offsetLeft - e.children[0].offsetLeft; return e.scrollLeft; });
  await x.p.evaluate(() => LV.redraw()); await sleep(200); return y > 50 && (await x.p.evaluate(() => document.querySelector(`[data-row="${window.__row}"] .lh-strip`).scrollLeft)) > 50;
});
it('page', 'the star is big enough to tap', async () => { const x = await phone(lab()); await ready(x.p); await find(x.p, 'cnn'); const b = await x.p.locator('#lvGrid .lv-star').first().boundingBox(); return b.width >= 40 && b.height >= 40; });
it('page', '25,000 channels: search answers within a second', async () => {
  const many = Array.from({ length: 24990 }, (_, i) => [1000 + i, `US| FILLER ${1000 + i}`, 3]), x = await phone(lab({ channels: [...CHANNELS, ...many] }), { app: true }); if (!(await ready(x.p, 40000))) return false; await sleep(3000);
  const ms = await x.p.evaluate(async () => { const q = document.querySelector('#lvQ'); q.value = 'espn'; const t = performance.now(); q.dispatchEvent(new Event('input')); while (!/ESPN/.test(document.querySelector('#lvGrid .lv-row b')?.textContent || '') || document.querySelectorAll('#lvGrid .lv-row').length !== 1) { if (performance.now() - t > 5000) break; await new Promise((r) => setTimeout(r, 20)); } return performance.now() - t; });
  return ms < 1000;
});

// Games: scores that keep up, and the banner on Home. The clock is Christmas Day 2026, in the NFL season.
const NOON = Date.parse('2026-12-25T18:00:00Z');
const nfl = (state, detail, start, away, home, cast = 'ESPN') => {
  const side = (homeAway, [location, name, abbreviation, score]) => ({ homeAway, score: String(score), team: { displayName: location + ' ' + name, shortDisplayName: name, name, location, abbreviation } });
  return { id: abbr(away, home), date: new Date(start).toISOString(), status: { type: { state, shortDetail: detail } }, competitions: [{ competitors: [side('home', home), side('away', away)], broadcasts: [{ names: [cast] }] }] };
};
const abbr = (a, b) => '9' + a[2].charCodeAt(0) + b[2].charCodeAt(0);
const EAGLES = (s) => ['Philadelphia', 'Eagles', 'PHI', s], COWBOYS = (s) => ['Dallas', 'Cowboys', 'DAL', s];
const bannerOn = (p) => p.evaluate(() => { const r = document.querySelector('#row-game'); return r && !r.classList.contains('hidden') ? r.innerText.replace(/\s+/g, ' ') : ''; });
it('games', 'a score changes by itself while the league is open', async () => {
  let s = 7; const x = await phone(lab({ espn: () => [nfl('in', 'Q2 5:00', NOON - 36e5, EAGLES(s), COWBOYS(3))] }), { clock: NOON });
  if (!(await ready(x.p))) return false; await sec(x.p, 'NFL'); if (!(await until(async () => /Eagles\s+7/.test(await text(x.p))))) return false;
  s = 14; await x.ctx.clock.runFor(63000); return !!(await until(async () => /Eagles\s+14/.test(await text(x.p))));
});
it('games', 'a refresh of the scores never replaces a search', async () => {
  const x = await phone(lab({ espn: () => [nfl('in', 'Q2 5:00', NOON - 36e5, EAGLES(7), COWBOYS(3))] }), { clock: NOON });
  if (!(await ready(x.p))) return false; await sec(x.p, 'NFL'); await until(async () => /Eagles/.test(await text(x.p)));
  await x.p.fill('#lvQ', 'cnn'); await x.ctx.clock.runFor(1000); await x.ctx.clock.runFor(63000); await sleep(500); return (await rows(x.p)).join() === 'CNN HD' || /CNN/.test((await rows(x.p)).join());
});
it('games', 'a channel that only names the teams by their short names is found', async () => {
  const x = await phone(lab({ channels: [...CHANNELS, [50, 'NFL 03: PHI @ DAL', 1], [51, 'NFL 04: PHI @ NYG', 1]], espn: () => [nfl('in', 'Q2 5:00', NOON - 36e5, EAGLES(7), COWBOYS(3))] }), { clock: NOON });
  if (!(await ready(x.p))) return false; await sec(x.p, 'NFL'); await x.p.locator('.gm-main').first().click();
  const got = await until(async () => { const a = await x.p.$$eval('.gm-chans .lv-row .lv-nm b', (r) => r.map((e) => e.textContent)); return a.length && a; }); return /DAL/.test(got[0]) && !got.some((n) => /NYG/.test(n));
});
it('games', 'a channel that names one of the teams is found, another game of that team is not', async () => {
  const x = await phone(lab({ channels: [...CHANNELS, [50, 'NFL 03: Eagles vs TBD', 1], [51, 'NFL 04: Eagles vs Giants', 1]], espn: () => [nfl('in', 'Q2 5:00', NOON - 36e5, EAGLES(7), COWBOYS(3)), nfl('post', 'Final', NOON - 80 * 36e5, EAGLES(9), ['New York', 'Giants', 'NYG', 0])] }), { clock: NOON });
  if (!(await ready(x.p))) return false; await sec(x.p, 'NFL'); await x.p.locator('.gm-main').first().click();
  const got = await until(async () => { const a = await x.p.$$eval('.gm-chans .lv-row .lv-nm b', (r) => r.map((e) => e.textContent)); return a.length && a; }); return got.some((n) => /TBD/.test(n)) && !got.some((n) => /Giants/.test(n));
});
it('games', 'a favorite team playing now is on Home, and a tap plays it', async () => {
  const x = await phone(lab({ espn: () => [nfl('in', 'Q3 8:42', NOON - 36e5, EAGLES(24), COWBOYS(17))] }), { clock: NOON, hash: '#/' });
  const t = await until(async () => bannerOn(x.p), 12000); if (!/LIVE.*Eagles vs Cowboys.*24.*17.*Q3 8:42/i.test(t || '')) return false;
  const covered = await x.p.evaluate(() => { const b = document.querySelector('#row-game button').getBoundingClientRect(), h = document.querySelector('#hero').getBoundingClientRect(); return h.top < b.bottom; }); if (covered) return false;
  await x.p.locator('#row-game button').click(); return !!(await until(async () => /ESPN/.test(await heading(x.p))));
});
it('games', 'the banner on Home follows the score', async () => {
  let s = 24; const x = await phone(lab({ espn: () => [nfl('in', 'Q3 8:42', NOON - 36e5, EAGLES(s), COWBOYS(17))] }), { clock: NOON, hash: '#/' });
  if (!(await until(async () => /24/.test(await bannerOn(x.p)), 12000))) return false; s = 31; await x.ctx.clock.runFor(61000); await x.ctx.clock.runFor(61000); return !!(await until(async () => /31/.test(await bannerOn(x.p))));
});
it('games', 'a game that starts in 12 minutes says so; one in two hours is not shown', async () => {
  const at = (min) => lab({ espn: () => [nfl('pre', '', NOON + min * 6e4, EAGLES(''), COWBOYS(''))] });
  const a = await phone(at(12), { clock: NOON, hash: '#/' }), b = await phone(at(120), { clock: NOON, hash: '#/' });
  return /SOON.*Starts in 1[12] min/i.test((await until(async () => bannerOn(a.p), 12000)) || '') && !(await bannerOn(b.p));
});
it('games', 'no banner for other teams, a game no channel carries, or the Kids profile', async () => {
  const other = await phone(lab({ espn: () => [nfl('in', 'Q1', NOON - 6e5, ['New York', 'Giants', 'NYG', 0], COWBOYS(3))] }), { clock: NOON, hash: '#/' });
  const none = await phone(lab({ espn: () => [nfl('in', 'Q1', NOON - 6e5, EAGLES(0), COWBOYS(3), 'Paramount+')] }), { clock: NOON, hash: '#/' });
  const kids = await phone(lab({ espn: () => [nfl('in', 'Q1', NOON - 6e5, EAGLES(0), COWBOYS(3))] }), { clock: NOON, hash: '#/', profile: 'p3' });
  await sleep(5000); return !(await bannerOn(other.p)) && !(await bannerOn(none.p)) && !(await bannerOn(kids.p)) && ![...other.errors, ...none.errors, ...kids.errors].length;
});

// ---------------------------------------------------------------- run
const only = process.argv[2], todo = LIST.filter((x) => !only || (x.area + ' ' + x.name).toLowerCase().includes(only.toLowerCase()));
const RUNS = +(process.env.RUNS || 1), result = Object.fromEntries(todo.map((x) => [x.area + ': ' + x.name, []]));
for (let run = 0; run < RUNS; run++) {
  const q = [...todo];
  await Promise.all(Array.from({ length: +(process.env.JOBS || 3) }, async () => {
    for (let x; (x = q.shift());) {
      const opened = []; let ok = false, why = '';
      try { ok = !!(await Promise.race([mine.run(opened, x.f), sleep(110000).then(() => { throw new Error('took too long'); })])); } catch (e) { why = String(e.message || e).split('\n')[0].slice(0, 140); }
      result[x.area + ': ' + x.name].push(ok);
      if (process.env.VERBOSE || !ok) console.log(`${ok ? 'PASS ' : 'FAIL '} [${run + 1}] ${x.area}: ${x.name}${why ? '  (' + why + ')' : ''}`);
      for (const c of opened) await c.close().catch(() => {});
    }
  }));
}
await chrome.close();
const names = Object.keys(result), pass = names.filter((n) => result[n].every(Boolean)), flaky = names.filter((n) => result[n].some(Boolean) && !result[n].every(Boolean));
console.log(`SCORE ${pass.length} of ${names.length}${RUNS > 1 ? ` (${RUNS} runs each)` : ''}${flaky.length ? '  UNSTEADY: ' + flaky.join(' | ') : ''}`);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(result, null, 1));
process.exit(pass.length >= +(process.env.EXPECT || names.length) ? 0 : 1);
