// Unit tests of the web movie player's state (VP in docs/app/js/title-play.js). No browser needed.
// Run: node tools/webtest/vp-test.mjs
import { appSource } from './appsrc.mjs';
const m = /\/\/ >>> VodPlayer[^\n]*\n([\s\S]*?)\/\/ <<< VodPlayer/.exec(appSource());
if (!m) { console.log('VP block not found'); process.exit(1); }
const VP = new Function(m[1] + '\nreturn VP;')();
const fails = [];
const eq = (n, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(`${n}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const run = (...ev) => ev.reduce((s, e) => VP.on(s, typeof e === 'string' ? { type: e } : e), VP.start());
const T = (t) => ({ type: 'time', t }), L = (i) => ({ type: 'load', i });
const play = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => T(from + k));

eq('plays', run(L(0), 'playing', ...play(0, 9)).goodT, 9);
{ const s = run(L(0), 'playing', ...play(0, 60), L(1));
  eq('the next way starts fresh', [s.phase, s.i, s.goodT, s.resumed], ['opening', 1, 0, false]);
  eq('what an earlier way played is not forgotten', s.best, 60);
  eq('a tap can still be asked for on the second way', VP.on(s, { type: 'needtap' }).phase, 'tap'); }
eq('no tap prompt over a playing video', run(L(0), 'playing', 'needtap').phase, 'playing');
eq('tapped starts the timers again', run(L(0), 'needtap', 'tapped').phase, 'opening');
{ const s = run(L(0), 'playing', ...play(0, 2090));
  eq('a jump to the header end is a stop', [VP.jumped(s, 12540), VP.on(s, T(12540)).goodT], [true, 2090]);
  eq('an end after a jump is where it stopped', VP.endAt(s, 12540, 12540), 2090);
  eq('a real end is the end', VP.endAt(run(L(0), 'playing', ...play(0, 100)), 101, 101), 101); }
{ const s = run(L(0), 'playing', ...play(0, 10), 'seeking');
  eq('a seek is not a jump', [VP.jumped(s, 5000), VP.on(s, T(5000)).goodT], [false, 10]);
  eq('after the seek the new place counts', VP.on(s, { type: 'seeked', t: 5000 }).goodT, 5000); }
{ const s = run(L(0), 'playing', ...play(0, 10), 'stuck');
  eq('stuck: the frozen position is not saved again', VP.savable(s), false);
  eq('stuck and the data comes back: plays on and saves again', [VP.on(s, T(11)).phase, VP.savable(VP.on(s, T(11)))], ['playing', true]);
  eq('the same second again is not coming back', VP.on(s, T(10)).phase, 'stuck'); }
eq('stuck needs a playing video', run(L(0), 'stuck').phase, 'opening');
{ const s = run(L(0), 'playing', ...play(0, 10), 'switch');
  for (const e of [L(1), { type: 'playing' }, { type: 'stuck' }, T(11), { type: 'seeked', t: 9 }]) eq('switching is final: ' + e.type, VP.on(s, e), s);
  eq('nothing is saved while switching', VP.savable(s), false); }
console.log(fails.length ? fails.join('\n') : 'vp ok'); process.exit(fails.length ? 1 : 0);
