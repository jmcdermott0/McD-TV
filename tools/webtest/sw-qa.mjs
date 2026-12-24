// The web app's service worker with the split files (app.css and js/*.js, each asked for as "<file>?v=<BUILD>").
//  1. The worker caches every file of its own version.
//  2. With the network gone, the app still opens from the cache.
//  3. A file asked for with another version is never served from this worker's cache: a page of one version
//     must not run scripts of another.
// Run: python3 srv.py & then node sw-qa.mjs   (CHROME_PATH: optional Chromium binary)
import { chromium } from 'playwright';
import { appBuild, appScripts } from './appsrc.mjs';

const BASE = 'http://127.0.0.1:8781/';
const build = appBuild();
const files = ['app.css', ...appScripts()];
const fails = [];
const ok = (name, cond, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + extra)); if (!cond) fails.push(name); };

const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(BASE + 'index.html');
const cached = await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 250));
  const keys = await caches.keys();
  const out = {};
  for (const k of keys) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search);
  return { controller: !!navigator.serviceWorker.controller, caches: out, build: BUILD };
});
ok('page runs BUILD ' + build, cached.build === build, JSON.stringify(cached.build));
ok('worker controls the page', cached.controller);
const names = Object.keys(cached.caches);
ok('one shell cache, named for this version', names.length === 1 && names[0] === 'jarvis-shell-' + build, JSON.stringify(names));
const have = cached.caches[names[0]] || [];
for (const f of files) ok('cached ' + f, have.includes('/' + f), JSON.stringify(have));

// 3 first (needs the worker and the network state under our control).
await ctx.setOffline(true);
const fetches = await page.evaluate(async ({ files, build }) => {
  const out = {};
  for (const f of files) {
    const same = await fetch(f + '?v=' + encodeURIComponent(build)).then((r) => r.ok, () => false);
    const other = await fetch(f + '?v=some-other-version').then((r) => r.ok, () => false);
    out[f] = { same, other };
  }
  return out;
}, { files, build });
for (const f of files) {
  ok('offline: ' + f + ' of this version comes from the cache', fetches[f].same === true);
  ok('offline: ' + f + ' of another version is not served from the cache', fetches[f].other === false);
}

// 2. Reopen with the network gone.
await page.reload({ waitUntil: 'load' }).catch((e) => errs.push('reload: ' + e.message));
await page.waitForTimeout(1500);
const offline = await page.evaluate(() => ({
  build: typeof BUILD !== 'undefined' ? BUILD : null, lv: typeof LV, start: typeof route,
  styled: getComputedStyle(document.body).backgroundColor, text: document.body.innerText.trim().length,
})).catch((e) => ({ err: String(e) }));
ok('offline: the app opens', offline.build === build && offline.lv === 'object' && offline.text > 20, JSON.stringify(offline));
ok('offline: the stylesheet applied', offline.styled && offline.styled !== 'rgba(0, 0, 0, 0)' && offline.styled !== 'rgb(255, 255, 255)', JSON.stringify(offline.styled));
ok('no script errors', errs.length === 0, errs.join(' | '));

await b.close();
console.log('FAILS ' + fails.length);
process.exit(fails.length ? 1 : 0);
