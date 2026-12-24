#!/usr/bin/env node
// Sets the web app's version: const BUILD in docs/app/index.html and every "?v=" on its stylesheet and scripts.
// Run it on every web change, so phones pick up the new version and never mix files of two versions.
//
//   node tools/webtest/bump-build.mjs            today's date, next number (2026-12-23.2 -> 2026-12-23.3)
//   node tools/webtest/bump-build.mjs 2027-01-02.1
//   node tools/webtest/bump-build.mjs --check    exit 1 unless BUILD, the ?v= values and sw.js's file list agree
import fs from 'node:fs';
import { APP_DIR, appBuild, appScripts } from './appsrc.mjs';

const file = new URL('index.html', APP_DIR);
let html = fs.readFileSync(file, 'utf8');
const cur = appBuild(html);
const arg = process.argv[2];

function problems(text) {
  const out = [];
  const build = appBuild(text);
  const vs = [...text.matchAll(/(?:href|src)="([^"?]+)\?v=([^"]*)"/g)];
  if (vs.length < 2) out.push('no versioned files found in index.html');
  for (const [, f, v] of vs) if (v !== build) out.push(`${f} has ?v=${v}, BUILD is ${build}`);
  const sw = fs.readFileSync(new URL('sw.js', APP_DIR), 'utf8');
  const m = /const APP_FILES = \[([^\]]*)\]/.exec(sw);
  const inSw = m ? [...m[1].matchAll(/"\.\/([^"]+)"/g)].map((x) => x[1]).sort() : [];
  const inPage = vs.map(([, f]) => f).sort();
  if (JSON.stringify(inSw) !== JSON.stringify(inPage)) out.push(`sw.js APP_FILES (${inSw.join(', ')}) differs from index.html (${inPage.join(', ')})`);
  for (const f of appScripts(text)) if (!fs.existsSync(new URL(f, APP_DIR))) out.push(`${f} is missing`);
  return out;
}

if (arg === '--check') {
  const p = problems(html);
  if (p.length) { console.error(p.join('\n')); process.exit(1); }
  console.log(`BUILD ${cur}: index.html, its files and sw.js agree`);
  process.exit(0);
}

let next = arg;
if (!next) {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const m = /^(\d{4}-\d{2}-\d{2})\.(\d+)$/.exec(cur);
  next = m && m[1] === today ? `${today}.${Number(m[2]) + 1}` : `${today}.1`;
}
if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(next)) { console.error(`"${next}" is not a build like 2026-12-23.2`); process.exit(1); }
html = html.replace(/const BUILD = "[^"]+"/, `const BUILD = "${next}"`).replace(/((?:href|src)="[^"?]+\?v=)[^"]*(")/g, `$1${next}$2`);
const p = problems(html);
if (p.length) { console.error(p.join('\n')); process.exit(1); }
fs.writeFileSync(file, html);
console.log(`BUILD ${cur} -> ${next}`);
