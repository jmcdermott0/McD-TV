// The web app's source as one text: index.html followed by every script it loads, in order.
// The app was one file until December 2026; tests that cut marked blocks out of the source (QF, LiveHome,
// TrueCrime rules, guideMatch) read it through here, so they work the same on the split files.
import fs from 'node:fs';

export const APP_DIR = new URL('../../docs/app/', import.meta.url);

/** The scripts index.html loads, in order, as paths under docs/app ("js/core.js"). */
export function appScripts(html = fs.readFileSync(new URL('index.html', APP_DIR), 'utf8')) {
  return [...html.matchAll(/<script src="([^"?]+)\?v=[^"]*"><\/script>/g)].map((m) => m[1]);
}

/** index.html plus its scripts, joined. */
export function appSource() {
  const html = fs.readFileSync(new URL('index.html', APP_DIR), 'utf8');
  return [html, ...appScripts(html).map((f) => fs.readFileSync(new URL(f, APP_DIR), 'utf8'))].join('\n');
}

/** const BUILD from index.html. */
export function appBuild(html = fs.readFileSync(new URL('index.html', APP_DIR), 'utf8')) {
  const m = /const BUILD = "([^"]+)"/.exec(html);
  if (!m) throw new Error('const BUILD not found in docs/app/index.html');
  return m[1];
}
