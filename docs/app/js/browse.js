"use strict";
// Jarvis web app, browse.js. Browse: True Crime, Home, Picked for you, watchlist queue, Browse, Search, Ask Jarvis.
// Classic scripts, loaded in order, share one global scope: top-level code may only use what this or an earlier file defines.
// const BUILD lives in index.html. Change it with: node tools/webtest/bump-build.mjs

// ---------- True Crime ----------
// One category (TCR.ID) on Home (the first 20 titles) and Browse > True Crime (the whole shelf), from one source.
// Mirrors TrueCrime.kt and TrueCrimeHub.kt on the TV: the same rules, marquee titles and TMDB queries.
// tools/webtest/truecrime-test.mjs runs TCR.shelf on tools/truecrime/fixture.txt (real TMDB data) and compares it
// with tools/truecrime/expected.json, which the TV's TrueCrimeTest reads too, so the two apps cannot drift.
// >>> TrueCrime rules (pure: no DOM, no network)
const TCR = (() => {
  const ID = "truecrime", LABEL = "True Crime", SUBTITLE = "Documentaries, docuseries and true-crime films";
  const DOCUMENTARY = 99, CRIME = 80, COMEDY = 35, ROMANCE = 10749, HISTORY = 36, WAR = 10752, WAR_POLITICS = 10768, ANIMATION = 16;
  const VETO_GENRES = new Set([10751, 10762, 14, 878, 10765, 10767, 10766]);
  const SHORT_FILM = "short film", TRUE_CRIME = "true crime";
  const CRIME_TERMS = [
    TRUE_CRIME, "serial killer", "murder", "murders", "homicide", "unsolved murder", "cold case", "wrongful conviction",
    "wrongful imprisonment", "miscarriage of justice", "death row", "criminal trial", "kidnapping", "abduction",
    "missing person", "missing child", "con man", "con artist", "conman", "fraud", "ponzi scheme", "cult", "heist",
    "bank robbery", "forensic science", "criminal investigation", "crime investigation", "crime documentary", "mafia",
    "organized crime", "drug lord", "cartel", "police corruption", "serial rapist", "sex crime",
  ];
  const OFF_TOPIC = [
    "holocaust", "world war", "nazi", "war crime", "concentration camp", "environmental", "ecology", "climate",
    "climate change", "pollution", "global warming", "disaster", "plane crash", "airplane accident", "airplane crash",
    "food industry", "factory farming", "financial crisis", "global economy", "covert operation",
  ];
  const REAL_STORY = [
    "based on true story", "based on a true story", "based on real events", "based on real person", "biography",
    "historical figure", "based on magazine newspaper or article",
  ];
  const DOC_DISCOVER_TERMS = [
    "serial killer", "murder investigation", "unsolved murder", "unsolved murders", "cold case", "wrongful conviction",
    "wrongful imprisonment", "murder trial", "crime documentary",
  ];
  // [type, name, year, documentary]. The documentaries lead the shelf in this order.
  const MARQUEE = [
    ["tv", "Making a Murderer", 2015, true], ["tv", "The Jinx", 2015, true], ["tv", "The Staircase", 2004, true],
    ["tv", "Don't F**k with Cats: Hunting an Internet Killer", 2019, true], ["tv", "I'll Be Gone in the Dark", 2020, true],
    ["tv", "Conversations with a Killer: The Ted Bundy Tapes", 2019, true], ["tv", "Night Stalker: The Hunt for a Serial Killer", 2021, true],
    ["movie", "O.J.: Made in America", 2016, true], ["tv", "The Keepers", 2017, true], ["tv", "Evil Genius", 2018, true],
    ["tv", "Wild Wild Country", 2018, true], ["tv", "Unsolved Mysteries", 2020, true], ["movie", "The Thin Blue Line", 1988, true],
    ["movie", "Paradise Lost: The Child Murders at Robin Hood Hills", 1996, true], ["movie", "American Murder: The Family Next Door", 2020, true],
    ["movie", "The Imposter", 2012, true], ["tv", "Murdaugh Murders: A Southern Scandal", 2023, true], ["tv", "Forensic Files", 1996, true],
    ["movie", "Zodiac", 2007, false], ["movie", "Killers of the Flower Moon", 2023, false], ["movie", "In Cold Blood", 1967, false],
    ["tv", "Mindhunter", 2017, false], ["tv", "When They See Us", 2019, false], ["tv", "American Crime Story", 2016, false],
    ["tv", "Dahmer - Monster: The Jeffrey Dahmer Story", 2022, false], ["tv", "The Act", 2019, false], ["tv", "Unbelievable", 2019, false],
    ["movie", "Dog Day Afternoon", 1975, false], ["movie", "Catch Me If You Can", 2002, false], ["movie", "Capote", 2005, false],
  ];
  /** HistoryEras.norm: lower case, words split on anything that is not a-z or 0-9. */
  const norm = (k) => String(k || "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ");
  /** HistoryEras.normName: letters and digits only. */
  const normName = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");
  function marqueeFor(type, name, year) {
    if (!(year > 0)) return null;
    const n = normName(name);
    return MARQUEE.find((m) => m[0] === type && normName(m[1]) === n && Math.abs(m[2] - year) <= 1) || null;
  }
  const typeOf = (t) => t.key.split(":")[0];
  const mq = (t) => marqueeFor(typeOf(t), t.name, t.year);
  const matches = (kw, term) => kw === term || (" " + kw + " ").includes(" " + term + " ");
  const anyMatch = (kws, terms) => kws.some((k) => terms.some((x) => matches(k, x)));
  const kwsOf = (t) => t.keywords.map(norm).filter(Boolean);
  /** TrueCrime.reason: "marquee", "doc", "drama" or null. t = { key, name, year, genres, keywords, votes, rating, american }. */
  function reason(t) {
    if (mq(t)) return "marquee";
    if (t.genres.some((g) => VETO_GENRES.has(g))) return null;
    const kws = kwsOf(t);
    if (kws.includes(SHORT_FILM)) return null;
    const tagged = kws.includes(TRUE_CRIME);
    if (t.genres.includes(DOCUMENTARY)) {
      if (tagged) return "doc";
      if (t.genres.some((g) => g === HISTORY || g === WAR || g === WAR_POLITICS)) return null;
      if (anyMatch(kws, OFF_TOPIC)) return null;
      return t.genres.includes(CRIME) || anyMatch(kws, CRIME_TERMS) ? "doc" : null;
    }
    if (!tagged || t.genres.includes(ANIMATION)) return null;
    if (t.genres.includes(CRIME)) return "drama";
    return anyMatch(kws, REAL_STORY) && !t.genres.some((g) => g === COMEDY || g === ROMANCE) ? "drama" : null;
  }
  function score(t) {
    const m = mq(t);
    const doc = t.genres.includes(DOCUMENTARY) || (m && m[3]);
    return Math.log10(t.votes + 1) + t.rating / 5 + (t.american ? 1 : 0) + (doc ? 1.5 : 0) + (m ? 1 : 0) + (kwsOf(t).includes(TRUE_CRIME) ? 0.5 : 0);
  }
  /** TrueCrime.shelf: title keys, the marquee documentaries first, then the rest by score. */
  function shelf(pool) {
    const seenKey = new Set(), groups = new Map();
    for (const t of pool) {
      if (seenKey.has(t.key)) continue; seenKey.add(t.key);
      const g = normName(t.name) + "|" + t.year;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(t);
    }
    const kept = [...groups.values()]
      .map((same) => same.find((x) => mq(x)) || same.reduce((a, b) => (b.votes > a.votes ? b : a)))
      .filter((t) => reason(t) !== null);
    const lead = (t) => { const m = mq(t); return m && m[3] ? MARQUEE.indexOf(m) : -1; };
    const led = kept.filter((t) => lead(t) >= 0).sort((a, b) => lead(a) - lead(b));
    const sc = new Map(kept.map((t) => [t.key, score(t)]));
    const rest = kept.filter((t) => lead(t) < 0).sort((a, b) => sc.get(b.key) - sc.get(a.key) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return led.concat(rest).map((t) => t.key);
  }
  return { ID, LABEL, SUBTITLE, DOCUMENTARY, CRIME, TRUE_CRIME, DOC_DISCOVER_TERMS, MARQUEE, norm, normName, marqueeFor, reason, score, shelf };
})();
// <<< TrueCrime rules
const TC = (() => {
  const TTL = 15 * 60000, MAX = 60, KW_MAX = 600;
  let mem = null, building = null;
  const NOT_KIDS_MOVIE = "16,10751,14,878,27", NOT_KIDS_TV = "16,10762,10765"; // HistoryHub.NOT_KIDS_*
  const load = (k) => readJSON(k) || {};
  const save = (k, o) => { try { LS.set(k, JSON.stringify(o)); } catch {} };
  /** TMDB keyword ids for exact names, kept on this device (0 = TMDB has none). */
  async function kwIds(names) {
    const c = load("mcdtv_tc_kwids"); let changed = false;
    await mapPool(names.filter((n) => !(n in c)), 4, async (n) => {
      try {
        const r = (await tmdb("/search/keyword", { query: n })).results || [];
        const hit = r.find((o) => String(o.name || "").toLowerCase() === n.toLowerCase());
        c[n] = hit ? hit.id : 0; changed = true;
      } catch {}
    });
    if (changed) save("mcdtv_tc_kwids", c);
    return names.map((n) => +c[n] || 0).filter((id) => id > 0);
  }
  /** Each title's plot keywords, normalized, kept on this device (one small request per new title). */
  async function keywordsOf(list) {
    const c = load("mcdtv_tc_kw"); const m = c.v === 1 && c.m ? c.m : {}; let changed = false;
    await mapPool(list.filter((t) => !((t.type + ":" + t.id) in m)), 6, async (t) => {
      try {
        const d = await tmdb(`/${t.type}/${t.id}/keywords`, {});
        m[t.type + ":" + t.id] = (d.keywords || d.results || []).map((k) => TCR.norm(k.name)).filter(Boolean).slice(0, 30).join(";");
        changed = true;
      } catch {}
    });
    if (changed) { const ks = Object.keys(m); for (const k of ks.slice(0, Math.max(0, ks.length - KW_MAX))) delete m[k]; save("mcdtv_tc_kw", { v: 1, m }); }
    const out = new Map();
    for (const t of list) out.set(t.type + ":" + t.id, String(m[t.type + ":" + t.id] || "").split(";").filter(Boolean));
    return out;
  }
  /** The marquee titles on TMDB (exact name, within a year), kept 30 days (a miss 7). */
  async function marqueeTitles() {
    const c = load("mcdtv_tc_marquee"), now = Date.now(); let changed = false;
    const got = await mapPool(TCR.MARQUEE, 4, async ([type, name, year]) => {
      const k = type + "|" + name + "|" + year, e = c[k];
      if (e && now - (e.at || 0) < (e.t ? 30 : 7) * 86400000) return e.t || null;
      try {
        let hit = null;
        for (const y of [year, year - 1, year + 1]) {
          const r = (await tmdb(`/search/${type}`, { query: name, include_adult: "false", [type === "movie" ? "year" : "first_air_date_year"]: y })).results || [];
          const o = r.find((x) => TCR.normName(x.title || x.name) === TCR.normName(name));
          if (o) { hit = norm(o, type); break; }
        }
        c[k] = hit ? { at: now, t: hit } : { at: now }; changed = true;
        return hit;
      } catch { return e && e.t || null; }
    });
    if (changed) save("mcdtv_tc_marquee", c);
    return got.filter(Boolean);
  }
  /** TrueCrimeHub.queries: the same discover calls (vote count order) the TV makes. */
  function queries(trueCrimeId, docIds) {
    const q = [];
    for (const type of ["tv", "movie"]) for (const page of [1, 2, 3]) q.push([type, page, { with_genres: TCR.DOCUMENTARY + "," + TCR.CRIME, "vote_count.gte": "20" }]);
    if (trueCrimeId) for (const type of ["tv", "movie"]) for (const page of [1, 2]) q.push([type, page, { with_keywords: String(trueCrimeId), without_genres: type === "movie" ? NOT_KIDS_MOVIE : NOT_KIDS_TV, "vote_count.gte": "20" }]);
    if (docIds) for (const type of ["tv", "movie"]) q.push([type, 1, { with_genres: String(TCR.DOCUMENTARY), with_keywords: docIds, "vote_count.gte": "20" }]);
    return q;
  }
  async function build() {
    const marquee = marqueeTitles();
    const [tc] = await kwIds([TCR.TRUE_CRIME]);
    const docIds = (await kwIds(TCR.DOC_DISCOVER_TERMS)).join("|");
    const pages = await mapPool(queries(tc, docIds), 6, ([type, page, p]) => api.discover(type, { ...p, sort_by: "vote_count.desc" }, page).catch(() => []));
    const seen = new Set();
    const cands = (await marquee).concat(pages.flat()).filter((t) => { const k = t.type + ":" + t.id; if (seen.has(k)) return false; seen.add(k); return true; });
    if (!cands.length) throw new Error("Couldn't load True Crime. Check the network and try again.");
    const kws = await keywordsOf(cands);
    const byKey = new Map(cands.map((t) => [t.type + ":" + t.id, t]));
    const american = (t) => (t.oc && t.oc.length ? t.oc.includes("US") : t.lang === "en");
    const pool = cands.map((t) => ({
      key: t.type + ":" + t.id, name: t.name, year: parseInt(t.year, 10) || 0, genres: (t.genres || []).map(Number),
      keywords: kws.get(t.type + ":" + t.id) || [], votes: t.votes || 0, rating: t.rating || 0, american: american(t),
    }));
    return TCR.shelf(pool).map((k) => byKey.get(k)).filter(Boolean);
  }
  /** The whole shelf (60 at most). Home shows the first 20 of this same list. Not on the Kids profile. */
  async function shelf(max = MAX) {
    if (isKids()) return [];
    if (!mem || Date.now() - mem.at > TTL) {
      building = building || build().then((l) => { mem = { at: Date.now(), list: l }; return l; }).finally(() => { building = null; });
      await building;
    }
    return mem.list.slice(0, max);
  }
  return { ID: TCR.ID, LABEL: TCR.LABEL, SUBTITLE: TCR.SUBTITLE, shelf, homeRow: () => shelf(20) };
})();

// ---------- Home ----------
function renderHome(v, tok) {
  const L = lists();
  if (isKids()) { renderKidsHome(v, tok, L); return; }
  // What you were watching comes first, then the banner; with nothing to resume that row is hidden and the banner leads.
  v.innerHTML = `<section class="hidden" id="row-game"></section>${rowShell("continue", "Continue Watching", "#/list?tab=continue", true)}
    <section class="hero" id="hero"><div class="sk" style="position:absolute;inset:0;border-radius:0"></div></section>
    ${rowShell("picked", "Picked for " + profileName(S.profile || "p1"), "")}
    ${rowShell("because", "Because You Watched", "")}
    ${rowShell("watchlist", "My Watchlist", "#/list")}
    <section class="row hidden" id="row-live"></section>
    ${rowShell(TC.ID, TC.LABEL, "#/browse/" + TC.ID)}
    ${rowShell("trending", "Trending This Week", "#/browse/trending")}
    ${rowShell("pm", "Popular Movies", "#/browse/popular?type=movie")}
    ${rowShell("ps", "Popular Shows", "#/browse/popular?type=tv")}
    ${rowShell("top", "Top Rated", "#/browse/top?type=movie")}
    ${rowShell("new", "New Releases", "#/browse/new?type=movie")}
    <footer>Posters and info from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</footer>`;
  homeListRows(tok, L);
  const who = profileName(S.profile || "p1");
  const trending = api.trending("all");
  // Picked for <profile> leads Home, as on the TV (Recommender.kt); Trending only when there are no picks.
  const picks = pickedFor(S.profile || "p1", L).catch(() => []);
  const heroOk = (items, kicker) => { if (tok !== routeTok) return false; const b = items.filter((t) => t.backdrop).slice(0, 6); if (!b.length) return false; renderHero(b, tok, kicker); return true; };
  homeDead = picks.then((items) => { if (!heroOk(items, "Picked for " + who)) return trending.then((t) => heroOk(t)); }).then(() => false)
    .catch((e) => { const h = $("#hero"); if (h && tok === routeTok) h.innerHTML = `<div class="notice" data-failed style="padding-top:120px"><h2>Couldn't load</h2><p class="muted">${esc(e.message)}${e.message === NO_NET ? " Home loads by itself when it is back." : ""}</p><button class="btn" data-act="reload">Try again</button></div>`; return true; });
  fillRow("picked", picks, posterCard, tok);
  const bw = becauseWatched(L);
  if (bw) {
    bw.name.then((n) => { if (tok !== routeTok) return; const h2 = $("#row-because h2"); if (n && h2) h2.textContent = "Because You Watched " + n; else { const r = $("#row-because"); if (r) r.classList.add("hidden"); } });
    fillRow("because", bw.items, posterCard, tok);
  }
  else { const r = $("#row-because"); if (r) r.classList.add("hidden"); }
  fillRow(TC.ID, TC.homeRow(), posterCard, tok); // the first 20 of the Browse > True Crime shelf
  let first = trending;
  fillRow("trending", () => { const p = first || api.trending("all"); first = null; return p; }, posterCard, tok);
  fillRow("pm", () => api.popular("movie"), posterCard, tok);
  fillRow("ps", () => api.popular("tv"), posterCard, tok);
  fillRow("top", () => api.top("movie"), posterCard, tok);
  fillRow("new", () => api.nowPlaying(), posterCard, tok);
  setTimeout(() => { homeLive(tok); homeGame(tok); }, 300); // after the page itself
}
/** The game banner, as on the TV's Home: a favorite team's game that is on, or starts within half an hour. */
let gameT = 0;
async function homeGame(tok) {
  clearTimeout(gameT);
  const g = document.visibilityState === "visible" && !$("#lvPlayer") ? await LV.gameNow().catch(() => null) : undefined;
  const r = $("#row-game"); if (tok !== routeTok || !r) return;
  if (g) {
    const score = g.live && g.mine.score !== "" && g.other.score !== "";
    r.innerHTML = `<button class="gbn" type="button" data-act="homegame" data-id="${esc(g.id)}"><span class="gbn-top"><b class="${g.live ? "on" : ""}">${g.live ? "LIVE" : "SOON"}</b><small>${esc(["YOUR TEAM", g.league, g.cast, g.channel].filter(Boolean).join(" · "))}</small></span>
      <span class="gbn-main"><strong>${esc(g.mine.nick || g.mine.short)} vs ${esc(g.other.nick || g.other.short)}</strong>${score ? `<em>${esc(g.mine.score)}<i>${esc(g.other.score)}</i></em>` : ""}</span><span class="gbn-st">${esc(g.status)} &#183; Tap to watch</span></button>`;
  } else if (g === null) r.innerHTML = "";
  if (g !== undefined) r.classList.toggle("hidden", !g);
  gameT = setTimeout(() => homeGame(tok), g === null ? 600000 : 60000);
}
/** Favorite channels with what is on now, as on the TV's Home. The row shows only when the channel list is there. */
async function homeLive(tok) {
  const r = $("#row-live"); if (!r || !lists().live.length || !(S.init && S.init.m3u_url)) return;
  const l = await LV.favNow().catch(() => []);
  if (tok !== routeTok || !r.isConnected || !l.length) return;
  r.innerHTML = `<div class="row-h"><h2>Live TV &#183; Favorites</h2><a href="#/live">Live TV &#8250;</a></div><div class="scroller">${l.map((c) => `<button class="lh-tile" type="button" data-act="homelive" data-k="${esc(c.key)}">
    <span class="lh-badge">${c.show ? "ON NOW" : ""}&#8203;</span><b>${esc(c.show || c.name)}</b><small>${esc(c.show ? c.name : "")}</small></button>`).join("")}</div>`;
  r.classList.remove("hidden");
}
let homeDead = Promise.resolve(false); // Home's banner could not load: its message stands for every row
// ---------- Picked for you ----------
// Mirrors Recommender.kt on the TV: each profile has its own starting taste (Dad: war, crime, comedy, history,
// stand-up, poker; Mom: her own favorites list; Kids: cartoons), plus what that profile watches and saves here.
// Nothing crosses between profiles.
const TASTE = {
  p1: { genres: [10752, 80, 35, 36], words: ["stand-up", "comedian", "poker"] },
  p2: { genres: [10749, 35, 14, 80, 10764, 99], words: ["true crime", "murder", "serial killer", "romantic comedy", "vampire", "fashion"] },
  p3: { genres: [16, 10751], words: [] },
};
// Favorites a person listed: strong likes from day one, a different few each day, never suggested back.
const STARTERS = {
  p2: [["tv", "Project Runway", 2004], ["tv", "Taskmaster", 2015], ["tv", "Survivor", 2000], ["tv", "Criminal Minds", 2005],
    ["movie", "Accepted", 2006], ["movie", "He's Just Not That Into You", 2009], ["movie", "The Love Hypothesis", 0],
    ["movie", "The Lord of the Rings: The Fellowship of the Ring", 2001], ["movie", "The Lord of the Rings: The Return of the King", 2003],
    ["movie", "The Hobbit: An Unexpected Journey", 2012], ["movie", "Harry Potter and the Philosopher's Stone", 2001],
    ["movie", "Harry Potter and the Deathly Hallows: Part 2", 2011], ["tv", "Merlin", 2008], ["tv", "Desperate Housewives", 2004],
    ["tv", "Game of Thrones", 2011], ["tv", "A Knight of the Seven Kingdoms", 2026], ["movie", "Saving Private Ryan", 1998],
    ["tv", "Girls", 2012], ["tv", "The Sex Lives of College Girls", 2021], ["tv", "My Mad Fat Diary", 2013],
    ["tv", "The Vampire Diaries", 2009], ["tv", "True Blood", 2008]],
};
// Movie genre -> the TV-show genre TMDB uses for it (shows have no War, Fantasy or Action of their own).
const TV_GENRE = { 10752: 10768, 14: 10765, 878: 10765, 28: 10759, 12: 10759 };
const canonGenre = (g) => ({ 10768: 10752, 10765: 14, 10759: 28 })[g] || g;
const STARTER_CACHE = "mcdtv_web_starters";
async function starterRefs(pid) {
  const list = STARTERS[pid]; if (!list) return [];
  const cache = readJSON(STARTER_CACHE) || {};
  let changed = false;
  const got = await mapPool(list, 4, async ([type, name, year]) => {
    const k = type + "|" + name + "|" + (year || "");
    if (!(k in cache)) {
      const yp = year ? (type === "movie" ? { primary_release_year: year } : { first_air_date_year: year }) : {};
      let res = (await tmdb(`/search/${type}`, { query: name, include_adult: "false", ...yp })).results || [];
      if (!res.length && year) res = (await tmdb(`/search/${type}`, { query: name, include_adult: "false" })).results || [];
      const hit = res.find((o) => TCR.norm(o.title || o.name) === TCR.norm(name)) || res[0];
      cache[k] = hit ? hit.id : 0; changed = true;
    }
    return cache[k] ? { type, id: +cache[k] } : null;
  });
  if (changed) LS.set(STARTER_CACHE, JSON.stringify(cache));
  return got.filter(Boolean);
}
function dayShuffle(arr, salt) {
  let h = 2166136261; for (const c of today() + salt) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const recs = (r) => tmdb(`/${r.type}/${r.id}/recommendations`, {}).then((d) => toList(d.results, r.type)).catch(() => []);
async function pickedFor(pid, L) {
  const T = TASTE[pid] || TASTE.p1;
  const own = [];
  const seen = new Set();
  for (const r of [...L.cont, ...L.favorites, ...L.watchlist]) {
    if (!r || !r.type || !r.id) continue;
    const k = r.type + ":" + r.id; if (seen.has(k)) continue; seen.add(k); own.push({ type: r.type, id: +r.id });
  }
  const starters = await starterRefs(pid).catch(() => []);
  const skip = new Set([...own, ...starters].map((r) => r.type + ":" + r.id));
  const seeds = [...own.slice(0, 4), ...dayShuffle(starters, pid).slice(0, own.length >= 4 ? 3 : 6)];
  const mg = T.genres.join("|"), tg = [...new Set(T.genres.map((g) => TV_GENRE[g] || g))].join("|");
  const pools = await Promise.all([
    ...seeds.map(recs),
    api.discover("movie", { with_genres: mg, "vote_count.gte": "300" }).catch(() => []),
    api.discover("tv", { with_genres: tg, "vote_count.gte": "100" }).catch(() => []),
    api.discover("movie", { with_genres: mg, sort_by: "vote_average.desc", "vote_count.gte": "1500" }).catch(() => []),
  ]);
  const like = new Set(T.genres.map(canonGenre));
  const byKey = new Map();
  pools.forEach((list, pi) => {
    const fromSeed = pi < seeds.length;
    for (const t of list) {
      const k = t.type + ":" + t.id;
      if (skip.has(k) || !t.poster) continue;
      if ((t.genres || []).some((g) => (g === 16 || g === 10751) && !like.has(g))) continue; // no cartoons for grown-ups
      const e = byKey.get(k) || { t, hits: 0 };
      if (fromSeed) e.hits++;
      byKey.set(k, e);
    }
  });
  const scored = [...byKey.values()].map(({ t, hits }) => {
    const g = (t.genres || []).map(canonGenre).filter((x) => like.has(x)).length;
    const text = (t.name + " " + t.overview).toLowerCase();
    const w = T.words.some((x) => text.includes(x)) ? 0.6 : 0;
    return { t, s: hits * 1.2 + Math.min(g, 3) * 0.7 + w + Math.min(t.rating || 0, 9) / 10 + Math.log10((t.votes || 0) + 10) / 4 };
  }).filter((x) => x.s > 1.2);
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, 24).map((x) => x.t);
}
/** "Because You Watched <the last thing this profile watched>": {name (promise), items}, or null when it hasn't watched anything yet. */
function becauseWatched(L) {
  const r = L.cont[0] || L.favorites[0];
  if (!r || !r.type || !r.id) return null;
  // Lists from the TV carry only ids: look the name up.
  const name = r.name ? Promise.resolve(r.name) : api.lite(r.type, r.id).then((d) => d.title || d.name || "").catch(() => "");
  return { name, items: recs({ type: r.type, id: +r.id }).then((l) => l.filter((t) => t.poster).slice(0, 20)) };
}
/** Kids profile Home: family and animation rows, like the TV (US rated G or PG movies, TMDB's Kids genre for shows). */
function renderKidsHome(v, tok, L) {
  v.innerHTML = `${rowShell("continue", "Continue Watching", "#/list?tab=continue", true)}<section class="hero" id="hero"><div class="sk" style="position:absolute;inset:0;border-radius:0"></div></section>
    ${rowShell("watchlist", "My Watchlist", "#/list")}
    ${rowShell("kfam", "Family Movies", "")}
    ${rowShell("kanim", "Animated Movies", "")}
    ${rowShell("kshows", "Kids Shows", "")}
    ${rowShell("kbest", "Best Rated Animation", "")}
    <footer>Posters and info from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</footer>`;
  homeListRows(tok, L);
  const fam = api.kidsMovies(10751);
  fam.then((items) => { if (tok === routeTok) renderHero(items.filter((t) => t.backdrop).slice(0, 6), tok, "Family pick"); })
    .catch(() => { const h = $("#hero"); if (h && tok === routeTok) h.remove(); });
  fillRow("kfam", fam, posterCard, tok);
  fillRow("kanim", api.kidsMovies(16), posterCard, tok);
  fillRow("kshows", api.kidsShows(), posterCard, tok);
  fillRow("kbest", api.kidsMovies(16, true), posterCard, tok);
}
function homeListRows(tok, L) {
  const cr = $("#row-continue"), wr = $("#row-watchlist"), hero = $("#hero");
  if (hero) hero.classList.toggle("below", !!L.cont.length); // not first on the page: it does not slide under the header
  if (cr) { if (!L.cont.length) cr.classList.add("hidden"); else { cr.classList.remove("hidden"); fillRow("continue", () => refsToTitles(L.cont, 20), contCard, tok); } }
  if (wr) { if (!L.watchlist.length) wr.classList.add("hidden"); else { wr.classList.remove("hidden"); fillRow("watchlist", () => refsToTitles(L.watchlist, 20), posterCard, tok); } }
}
function renderHero(items, tok, kicker) {
  const h = $("#hero"); if (!h || !items.length) { if (h) h.remove(); return; }
  h.innerHTML = items.map((t, i) => `<div class="slide${i ? "" : " on"}" aria-hidden="${i ? "true" : "false"}">
      <div class="bd" style="background-image:url('${IMG}w1280${t.backdrop}')"></div><div class="shade"></div>
      <div class="content"><div class="kicker">${kicker ? esc(kicker) : i === 0 ? "#1 Trending this week" : "Trending " + typeLabel(t.type)}</div>
        <h1>${esc(t.name)}</h1>
        <div class="meta">${esc([typeLabel(t.type), t.year, t.rating ? "★ " + t.rating.toFixed(1) : ""].filter(Boolean).join("  ·  "))}</div>
        <p>${esc(t.overview)}</p>
        <div class="actions"><button class="btn primary" ${playAttrs(t)}>&#9654; Play on TV</button><a class="btn" href="#/title/${t.type}/${t.id}">More info</a></div>
      </div></div>`).join("") +
    `<div class="dots">${items.map((_, i) => `<button aria-label="Show item ${i + 1}" class="${i ? "" : "on"}" data-slide="${i}"></button>`).join("")}</div>`;
  let cur = 0;
  const show = (n) => {
    const slides = $$(".slide", h), dots = $$(".dots button", h);
    if (!slides.length) return;
    cur = (n + slides.length) % slides.length;
    slides.forEach((s, i) => { s.classList.toggle("on", i === cur); s.setAttribute("aria-hidden", i === cur ? "false" : "true"); });
    dots.forEach((d, i) => d.classList.toggle("on", i === cur));
  };
  h.addEventListener("click", (e) => { const d = e.target.closest("[data-slide]"); if (d) { show(+d.dataset.slide); clearInterval(heroTimer); } });
  let x0 = null;
  h.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  h.addEventListener("touchend", (e) => {
    const dx = x0 == null ? 0 : e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) { show(cur + (dx < 0 ? 1 : -1)); clearInterval(heroTimer); }
  }, { passive: true });
  if (items.length > 1 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    heroTimer = setInterval(() => { if (tok !== routeTok) return clearInterval(heroTimer); if (!document.hidden && h.getBoundingClientRect().bottom > 120 && !h.matches(":hover") && !h.contains(document.activeElement)) show(cur + 1); }, 8000);
  }
}
function onListsChanged() {
  const { path } = parseRoute();
  const name = path[0] || "home";
  if (name === "home" && $("#row-continue")) {
    const c = $("#row-continue"), w = $("#row-watchlist");
    c.outerHTML = rowShell("continue", "Continue Watching", "#/list?tab=continue", true);
    w.outerHTML = rowShell("watchlist", "My Watchlist", "#/list");
    homeListRows(routeTok, lists());
  } else if (name === "list") route();
  else if (name === "live") LV.redraw();
  syncWL();
}
function syncWL() {
  $$('[data-act="wl"]').forEach((b) => {
    const on = inWL(b.dataset.type, b.dataset.id);
    b.setAttribute("aria-pressed", String(on));
    b.innerHTML = on ? "&#10003; In Watchlist" : "+ Watchlist";
  });
}

// ---------- watchlist edits while the TV is off ----------
// Each edit is kept here until the TV confirms it ("ack"). A TV that is off or doesn't answer gets the edit again
// when it is back online (setStatus "online"; no polling of our own). The newest edit per title wins; at most 100.
const WLQ = (() => {
  const KEY = "mcdtv_web_wlq", MAX = 100, TIMEOUT = 8000;
  let lastFlush = 0;
  const load = () => { const a = readJSON(KEY); return Array.isArray(a) ? a.filter((x) => x && x.cmd && x.pid && Date.now() - (+x.at || 0) < 7 * 86400000) : []; }; // a week at most
  const save = (a) => { if (a.length) LS.set(KEY, JSON.stringify(a.slice(-MAX))); else LS.del(KEY); };
  const same = (x, pid, type, id) => x.pid === pid && x.cmd.type === type && +x.cmd.id === +id;
  async function post(item) {
    const req = newReq();
    item.reqs = [...(item.reqs || []).slice(-4), req];
    const a = load().filter((x) => !same(x, item.pid, item.cmd.type, item.cmd.id)); a.push(item); save(a);
    await relaySend({ ...item.cmd, req, ts: Date.now() });
    return req;
  }
  /** A watchlist edit from this page: sent now, and kept until the TV answers. */
  async function send(cmd, pid) {
    const item = { pid, cmd, at: Date.now(), reqs: [] };
    const later = () => toast("Saved here. Your TV gets it when it is back on.", "ok");
    if (!S.link || !S.key) { save([...load().filter((x) => !same(x, pid, cmd.type, cmd.id)), item]); later(); return; }
    let req;
    try { req = await post(item); } catch { later(); return; }
    pending.set(req, setTimeout(() => { pending.delete(req); if (load().some((x) => (x.reqs || []).includes(req))) later(); }, S.status === "offline" ? 5000 : TIMEOUT));
  }
  function acked(req) {
    if (!req) return;
    const a = load(), b = a.filter((x) => !(x.reqs || []).includes(req));
    if (b.length !== a.length) save(b);
  }
  async function flush() {
    if (!S.link || !S.key || S.status !== "online" || Date.now() - lastFlush < 30000) return;
    const a = load(); if (!a.length) return;
    lastFlush = Date.now();
    for (const item of a) {
      // Re-read each title before resending: an edit made during this flush (or an ack) wins over the snapshot,
      // so the TV never gets an older on/off last.
      const cur = load().find((x) => same(x, item.pid, item.cmd.type, item.cmd.id));
      if (!cur || cur.at !== item.at) continue;
      try { await post(cur); } catch { return; }
      await sleep(300);
    }
  }
  /** Applies edits the TV hasn't confirmed to a profile's lists [L] (from the TV or the house copy). */
  function overlay(pid, L) {
    if (!L) return;
    for (const x of load()) {
      if (x.pid !== pid) continue;
      const t = x.cmd.type, id = +x.cmd.id;
      const wl = (L.watchlist || []).filter((r) => !(r.type === t && +r.id === id));
      if (x.cmd.on) wl.unshift({ type: t, id });
      L.watchlist = wl;
    }
  }
  return { send, acked, flush, overlay, size: () => load().length };
})();

// ---------- Browse ----------
const KINDS = {
  trending: { title: "Trending", types: ["all", "movie", "tv"], fetch: (ty, v, p) => api.trending(ty, p) },
  popular: { title: "Popular", types: ["movie", "tv"], fetch: (ty, v, p) => api.popular(ty, p) },
  top: { title: "Top Rated", types: ["movie", "tv"], fetch: (ty, v, p) => api.top(ty, p) },
  new: { title: "New Releases", types: ["movie", "tv"], fetch: (ty, v, p) => (ty === "movie" ? api.nowPlaying(p) : api.newShows(p)) },
  year: { title: "By Year", types: ["movie", "tv"], picker: "year", fetch: (ty, v, p) => api.byYear(ty, +v || thisYear, p) },
  lang: { title: "By Language", types: ["movie", "tv"], picker: "lang", fetch: (ty, v, p) => api.byLang(ty, v || "en", p) },
  genre: { title: "Genres", types: ["movie", "tv"], picker: "genre", fetch: (ty, v, p) => api.byGenre(ty, v || (ty === "tv" ? 10759 : 28), p) },
  service: { title: "Streaming", types: ["movie", "tv"], picker: "service", fetch: (ty, v, p) => api.byService(ty, v || 8, p) },
  // True Crime: one page, the whole shelf; Home's row is its first 20 (TC.shelf).
  [TC.ID]: { title: TC.LABEL, types: ["all"], fetch: (ty, v, p) => (p === 1 ? TC.shelf() : Promise.resolve([])) },
};
// Browse, like the TV (ui/BrowseHub.kt): a spotlight that follows the tile or poster you point at, Explore tiles
// with art from their first title, then poster rows. Genre, language and service chips stay at the bottom.
function renderBrowse(v, tok) {
  const kids = isKids();
  const hubs = [
    ["trending", "#/browse/trending", "Trending", "Most watched this week"],
    ...(kids ? [] : [[TC.ID, "#/browse/" + TC.ID, TC.LABEL, TC.SUBTITLE]]),
    ["new", "#/browse/new?type=movie", "New Releases", "In theaters and new series"],
    ["top", "#/browse/top?type=movie", "Top Rated", "The best rated, US titles"],
    ["popular", "#/browse/popular?type=movie", "Popular", "Movies and shows"],
    ["genre", "#/browse/genre?type=movie&v=" + (kids ? 16 : 28), "Genres", kids ? "Animation, Family, Adventure" : "Action, Comedy, Drama and more"],
    ["year", "#/browse/year?type=movie&v=" + thisYear, "By Year", "Pick any year"],
    ["lang", "#/browse/lang?type=movie&v=ko", "By Language", "Spanish, Korean, Japanese, Hindi"],
    ["service", "#/browse/service?type=tv&v=8", "Streaming Services", "What's on each service"],
    ["live", "#/live", "Live TV", "Channels from your playlist"],
  ];
  const tile = ([k, href, name, sub]) => `<a class="tile art" data-hub="${esc(k)}" href="${href}">${esc(name)}<small>${esc(sub)}</small></a>`;
  v.innerHTML = `<section class="bspot" id="bspot"><div class="bd"></div><div class="tx"><span class="k">${kids ? "Family pick" : "Trending now"}</span><h1>Browse</h1><p class="m"></p><p class="o"></p></div></section>
    <div class="page bpage"><div class="section-h"><h2>Explore</h2></div>
    <div class="tiles hub">${hubs.map(tile).join("")}</div></div>
    ${rowShell("b-trending", kids ? "Family Movies" : "Trending This Week", kids ? "" : "#/browse/trending")}
    ${kids ? "" : rowShell("b-tc", TC.LABEL, "#/browse/" + TC.ID)}
    ${rowShell("b-new", kids ? "Animated" : "New Releases", kids ? "" : "#/browse/new?type=movie")}
    ${rowShell("b-top", "Top Rated Movies", kids ? "" : "#/browse/top?type=movie")}
    ${rowShell("b-shows", kids ? "Kids Shows" : "Popular Shows", kids ? "" : "#/browse/popular?type=tv")}
    <div class="page bpage"><div class="section-h"><h2>Streaming services</h2></div>
    <div class="tiles hub">${SERVICES.map(([id, n]) => `<a class="tile art svc" data-svc="${id}" href="#/browse/service?type=tv&v=${id}">${esc(n)}<small>Movies and shows</small></a>`).join("")}</div>
    <div class="section-h"><h2>Movie genres</h2></div>
    <div class="chips" style="flex-wrap:wrap">${movieGenres().map(([id, n]) => `<a class="chip" href="#/browse/genre?type=movie&v=${id}">${esc(n)}</a>`).join("")}</div>
    <div class="section-h"><h2>Show genres</h2></div>
    <div class="chips" style="flex-wrap:wrap">${tvGenres().map(([id, n]) => `<a class="chip" href="#/browse/genre?type=tv&v=${id}">${esc(n)}</a>`).join("")}</div>
    <div class="section-h"><h2>Languages</h2></div>
    <div class="chips" style="flex-wrap:wrap">${LANGS.map(([c, n]) => `<a class="chip" href="#/browse/lang?type=movie&v=${c}">${esc(n)}</a>`).join("")}</div></div>
    <footer>Posters and info from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</footer>`;
  const safe = (p) => p.catch(() => []);
  const tr = safe(kids ? api.kidsMovies(10751) : api.trending("all"));
  const nw = safe(kids ? api.kidsMovies(16) : api.nowPlaying());
  const tp = safe(kids ? api.kidsMovies(16, true) : api.top("movie"));
  const sh = safe(kids ? api.kidsShows() : api.popular("tv"));
  const tc = kids ? Promise.resolve([]) : safe(TC.shelf());
  fillRow("b-trending", tr, posterCard, tok); if (!kids) fillRow("b-tc", tc, posterCard, tok);
  fillRow("b-new", nw, posterCard, tok); fillRow("b-top", tp, posterCard, tok); fillRow("b-shows", sh, posterCard, tok);
  // Spotlight: a title (backdrop, year, score, overview) or a tile (its name and line).
  const spot = (o) => { const el = $("#bspot"); if (!el || tok !== routeTok) return;
    if (o.bd) el.querySelector(".bd").style.backgroundImage = `url(${IMG}w1280${o.bd})`; // no art: keep the last backdrop
    el.querySelector(".k").textContent = o.k || ""; el.querySelector("h1").textContent = o.h || "Browse";
    el.querySelector(".m").textContent = o.m || ""; el.querySelector(".o").textContent = o.o || ""; };
  const tSpot = (t, k) => ({ k, h: t.name, m: [t.year, typeLabel(t.type), t.rating ? "TMDB " + t.rating.toFixed(1) : ""].filter(Boolean).join("  ·  "), o: t.overview || "", bd: t.backdrop });
  const firstBd = (l, skip = 0) => (l || []).slice(skip).find((t) => t.backdrop);
  tr.then((l) => { const t = firstBd(l); if (t) spot(tSpot(t, kids ? "Family pick" : "Trending now")); });
  // Art for each tile: its first title's backdrop (one shared fetch per list; the rest are one page each).
  // Kids: every tile's art comes from the kids lists already loaded (no grown-up backdrops).
  const art = kids ? { trending: tr, new: nw, top: tp, popular: tr.then((l) => l.slice(2)), genre: nw.then((l) => l.slice(1)), year: tp.then((l) => l.slice(1)), lang: nw.then((l) => l.slice(3)), service: sh, live: sh.then((l) => l.slice(1)) }
    : { trending: tr, [TC.ID]: tc, new: nw, top: tp, popular: safe(api.popular("movie")), genre: safe(api.byGenre("movie", 28)),
    year: safe(api.byYear("movie", thisYear - 1)), lang: safe(api.byLang("movie", "ko")), service: sh, live: sh.then((l) => l.slice(1)) };
  // One picture per tile, never the same one twice, in tile order (BrowseHubs.assignArt on the TV).
  const bdOf = {};
  const order = hubs.map((h) => h[0]).filter((k) => art[k]);
  Promise.all(order.map((k) => art[k].catch(() => []))).then((lists) => {
    if (tok !== routeTok) return;
    const used = new Set();
    order.forEach((k, i) => {
      const t = (lists[i] || []).find((x) => x.backdrop && !used.has(x.backdrop)); const a = v.querySelector(`.tile[data-hub="${k}"]`);
      if (!t || !a) return; used.add(t.backdrop); bdOf[k] = t.backdrop;
      a.style.backgroundImage = `linear-gradient(180deg,rgba(5,6,7,.2),rgba(5,6,7,.92)),url(${IMG}w780${t.backdrop})`;
    });
  });
  if (!kids) for (const [id] of SERVICES) safe(api.byService("tv", id)).then((l) => { const t = firstBd(l); const a = v.querySelector(`.tile[data-svc="${id}"]`); if (!t || !a || tok !== routeTok) return; a.dataset.bd = t.backdrop; a.dataset.top = t.name; a.querySelector("small").textContent = "Popular now: " + t.name; a.style.backgroundImage = `linear-gradient(180deg,rgba(5,6,7,.2),rgba(5,6,7,.92)),url(${IMG}w780${t.backdrop})`; });
  // Pointing at a tile or a poster moves the spotlight (hover on a computer, focus with a keyboard or remote).
  const lists = { "b-trending": tr, "b-tc": tc, "b-new": nw, "b-top": tp, "b-shows": sh };
  const onPoint = (e) => { const a = e.target.closest && e.target.closest("a.tile, a.card"); if (!a || !v.contains(a)) return;
    if (a.classList.contains("tile")) { spot({ k: "Explore", h: a.firstChild ? a.firstChild.textContent : "", m: a.querySelector("small") ? a.querySelector("small").textContent : "", o: "", bd: bdOf[a.dataset.hub] || a.dataset.bd || "" }); return; }
    const row = a.closest(".row"); const id = row && row.id.replace(/^row-/, ""); const m = /#\/title\/(\w+)\/(\d+)/.exec(a.getAttribute("href") || ""); if (!id || !m || !lists[id]) return;
    lists[id].then((l) => { const t = l.find((x) => x.type === m[1] && String(x.id) === m[2]); if (t) spot(tSpot(t, row.querySelector("h2").textContent)); }); };
  v.addEventListener("mouseover", onPoint); v.addEventListener("focusin", onPoint);
}
function renderGrid(v, tok, kind, q) {
  if (!KINDS[kind] || (isKids() && kind === TC.ID)) return renderGrid(v, tok, "trending", q);
  const K = KINDS[kind];
  let type = q.get("type"); if (!K.types.includes(type)) type = K.types[0];
  let val = q.get("v") || "";
  if (K.picker === "genre") { const gl = type === "tv" ? tvGenres() : movieGenres(); if (!gl.some(([id]) => String(id) === val)) val = String(gl[0][0]); }
  const href = (ty, vv) => `#/browse/${kind}?type=${ty}${vv ? "&v=" + encodeURIComponent(vv) : ""}`;
  let title = K.title, picker = "";
  if (K.picker === "year") {
    const y = +val || thisYear; title = "Released in " + y;
    picker = `<select id="yearSel" aria-label="Year">${Array.from({ length: thisYear - 1949 + 1 }, (_, i) => thisYear + 1 - i).map((yy) => `<option ${yy === y ? "selected" : ""}>${yy}</option>`).join("")}</select>`;
  } else if (K.picker === "lang") {
    const cur = val || "en"; title = (LANGS.find(([c]) => c === cur) || [cur, cur])[1];
    picker = `<div class="chips">${LANGS.map(([c, n]) => `<a class="chip${c === cur ? " on" : ""}" href="${href(type, c)}">${esc(n)}</a>`).join("")}</div>`;
  } else if (K.picker === "genre") {
    const gl = type === "tv" ? tvGenres() : movieGenres(); title = (gl.find(([id]) => String(id) === val) || [0, "Genres"])[1];
    picker = `<div class="chips">${gl.map(([id, n]) => `<a class="chip${String(id) === val ? " on" : ""}" href="${href(type, id)}">${esc(n)}</a>`).join("")}</div>`;
  } else if (K.picker === "service") {
    const cur = +val || 8; title = (SERVICES.find(([id]) => id === cur) || [0, "Streaming"])[1];
    picker = `<div class="chips">${SERVICES.map(([id, n]) => `<a class="chip${id === cur ? " on" : ""}" href="${href(type, id)}">${esc(n)}</a>`).join("")}</div>`;
  }
  const tl = { all: "All", movie: "Movies", tv: "Shows" };
  const typeSwitch = K.types.length > 1 ? `<div class="seg" role="tablist">${K.types.map((t) => {
    let vv = val;
    if (K.picker === "genre" && t !== type) { const gl = t === "tv" ? tvGenres() : movieGenres(); if (!gl.some(([id]) => String(id) === val)) vv = String(gl[0][0]); }
    return `<button role="tab" aria-selected="${t === type}" class="${t === type ? "on" : ""}" data-href="${href(t, vv)}">${tl[t]}</button>`;
  }).join("")}</div>` : "";
  v.innerHTML = `<div class="page"><a class="muted" href="#/browse" style="font-size:13px;font-weight:600">&#8249; Browse</a><h1>${esc(title)}</h1>
    <div class="toolbar">${typeSwitch}${K.picker === "year" ? picker : ""}</div>
    ${K.picker && K.picker !== "year" ? picker : ""}
    <div id="gridWrap">${gridSkeleton(18)}</div>
    <div class="more"><button class="btn hidden" id="moreBtn">Load more</button></div></div>`;
  $$(".seg button", v).forEach((b) => b.addEventListener("click", () => { location.hash = b.dataset.href; }));
  const ys = $("#yearSel", v); if (ys) ys.addEventListener("change", () => { location.hash = href(type, ys.value); });
  let page = 0, busy = false, done = false; const seen = new Set();
  const wrap = $("#gridWrap", v), more = $("#moreBtn", v);
  async function load() {
    if (busy || done) return; busy = true; more.textContent = "Loading…"; let again = false;
    try {
      const items = await K.fetch(type, val, page + 1);
      if (tok !== routeTok) return;
      page++;
      const fresh = items.filter((t) => { const k = t.type + ":" + t.id; if (seen.has(k)) return false; seen.add(k); return true; });
      if (page === 1) wrap.innerHTML = `<div class="grid" id="grid"></div>`;
      $("#grid", wrap).insertAdjacentHTML("beforeend", fresh.map(posterCard).join(""));
      if (page === 1 && !fresh.length) wrap.innerHTML = `<p class="muted">Nothing here with your current settings.</p>`;
      if (!items.length || page >= 30) done = true;
      more.classList.toggle("hidden", done); more.textContent = "Load more";
      // Short pages (origin filter removed many): keep the screen full.
      if (!done && document.documentElement.scrollHeight < window.innerHeight * 1.6) again = true;
    } catch (e) {
      if (tok !== routeTok) return;
      if (page === 0) wrap.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
      more.textContent = "Try again"; more.classList.remove("hidden");
    } finally { busy = false; }
    if (again) return load(); // only after this page is done, or two loads ask for the same page and one is skipped
  }
  more.addEventListener("click", load);
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => { if (tok !== routeTok) return io.disconnect(); if (es.some((e) => e.isIntersecting)) load(); }, { rootMargin: "600px" });
    io.observe(more.parentElement);
  }
  load();
}

// ---------- Search ----------
let searchTimer = 0;
const DESCRIBE_WORDS = new Set(["movie","movies","film","show","series","where","about","with","that","who","plays","played","starring","like","guy","girl","man","woman","kid","kids","what","which","remember"]);
function looksLikeDescription(q) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean);
  return q.trim().endsWith("?") || w.length >= 5 || (w.length >= 3 && w.some((x) => DESCRIBE_WORDS.has(x)));
}
function renderSearch(v, tok, q0) {
  v.innerHTML = `<div class="page"><div class="search-h"><h1>Jarvis</h1></div>
    <div class="searchbox"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
    <input id="q" type="search" placeholder="Search or ask Jarvis&#8230;" autocomplete="off" enterkeyhint="search" maxlength="600" value="${esc(q0)}" aria-label="Search or ask Jarvis"></div>
    <p class="muted" style="margin:6px 0 0">Type a title, or describe one ("the movie where&#8230;") and press Enter.</p>
    <div class="askex" id="askEx">${ASK_EXAMPLES.map((e) => `<button class="chip" type="button" data-ex="${esc(e)}">${esc(e)}</button>`).join("")}</div>
    <div id="askOut" aria-live="polite"></div>
    <div id="results"></div></div>`;
  const input = $("#q", v), out = $("#results", v), askOut = $("#askOut", v), ex = $("#askEx", v);
  let qtok = 0;
  function ask(q) { ex.classList.add("hidden"); runAsk(q, askOut, tok); }
  async function run(q, entered) {
    const my = ++qtok;
    history.replaceState(null, "", "#/search" + (q ? "?q=" + encodeURIComponent(q) : ""));
    curHash = location.hash;
    if (!q.trim()) {
      askOut.innerHTML = ""; ex.classList.remove("hidden");
      out.innerHTML = rowShell("sugg", "Trending", "#/browse/trending").replace('class="row"', 'class="row" style="margin:0 calc(-1*var(--gut))"');
      fillRow("sugg", api.trending("all"), posterCard, tok);
      return;
    }
    ex.classList.add("hidden");
    const describe = looksLikeDescription(q);
    if (entered && describe) ask(q.trim()); else if (!entered) askOut.innerHTML = "";
    out.innerHTML = gridSkeleton(12);
    try {
      const r = await api.search(q.trim());
      if (my !== qtok || tok !== routeTok) return;
      if (!r.titles.length && !r.people.length) {
        if (entered && !describe) { out.innerHTML = ""; ask(q.trim()); return; }
        out.innerHTML = `<p class="muted">No titles match "${esc(q)}". Press Enter to ask Jarvis.</p>`;
        return;
      }
      out.innerHTML = (r.people.length ? `<div class="section-h" style="margin-top:4px"><h2>People</h2></div><div class="scroller" style="margin:0 calc(-1*var(--gut));padding-top:4px">${r.people.slice(0, 20).map(personCard).join("")}</div>` : "") +
        (r.titles.length ? `<div class="section-h"><h2>Titles</h2></div><div class="grid">${r.titles.map(posterCard).join("")}</div>` : "") +
        (describe && entered ? "" : `<p class="muted" style="margin-top:14px">Not what you meant? <button class="btn small" type="button" id="tryAsk">&#10022; Ask Jarvis</button></p>`);
      const ta = $("#tryAsk", out); if (ta) ta.addEventListener("click", () => { ask(q.trim()); askOut.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
    } catch (e) { if (my === qtok) out.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }
  input.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { if (tok === routeTok) run(input.value, false); }, 350); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { clearTimeout(searchTimer); run(input.value, true); input.blur(); } });
  $$("#askEx .chip", v).forEach((b) => b.addEventListener("click", () => { input.value = b.dataset.ex; run(b.dataset.ex, true); }));
  run(q0, !!q0);
  if (matchMedia("(min-width:900px)").matches || !q0) setTimeout(() => input.focus({ preventScroll: true }), 30);
}

// ---------- Ask Jarvis ----------
const ASK_EXAMPLES = [
  "Robert Downey Jr plays a genius inventor who builds a suit",
  "Space movie where they travel through a wormhole to save humanity",
  "Show about a chemistry teacher who starts making drugs",
];
const ASK_OFF = "Your TV is off or not answering. Ask Jarvis needs it on, or turn on \"Use Jarvis on this device\" in Settings.";
let askTok = 0;
/** Sends {cmd:"ask"} to the TV (after a quick check that it is on) and waits up to 40 s for its {type:"ask"} reply. */
async function askTv(q) {
  if (!S.link) throw new Error("Link your TV first: open Settings in this app.");
  if (!(await tvAlive())) throw new Error(ASK_OFF);
  return new Promise((resolve, reject) => {
    const req = newReq();
    const t = setTimeout(() => { askWait.delete(req); reject(new Error(ASK_OFF)); }, 40000);
    askWait.set(req, (m) => { clearTimeout(t); askWait.delete(req); resolve(m); });
    relaySend({ cmd: "ask", req, ts: Date.now(), q: q.slice(0, 600) })
      .catch(() => { clearTimeout(t); askWait.delete(req); reject(new Error("Couldn't reach the relay. Check your internet.")); });
  });
}

// ---------- Ask Jarvis on this device (mirrors data/Jarvis.kt) ----------
const JV = (() => {
  const API_URL = "https://api.anthropic.com/v1/messages";
  const API_VERSION = "2023-06-01";
  const DEFAULT_MODEL = "claude-sonnet-5-5";
  const FALLBACK_MODEL = "claude-haiku-5-5";
  const TIMEOUT_MS = 30000, MAX_GUESSES = 6, MAX_QUESTION = 600;
  const BAD_KEY = "Your Jarvis key was rejected. Check it on the Control page.";
  const BUSY = "Jarvis is busy. Try again in a moment.";
  const OFFLINE = "Jarvis could not be reached. Check your internet connection.";
  const SLOW = "Jarvis took too long to answer. Try again.";
  const DOWN = "Jarvis is unavailable right now. Try again in a moment.";
  const CONFUSED = "Jarvis could not read that answer. Try again, or describe it another way.";
  const SYSTEM_PROMPT = [
    "You are Jarvis, the user's home media assistant. You speak like a refined British butler who",
    "happens to be an AI: calm, precise, impeccably polite, with dry understated wit. You address the",
    "user as \"sir\". Never quote films or reuse famous movie lines; every line is your own.",
    "Your task: identify films and TV series from vague descriptions (half-remembered plots, actors,",
    "scenes, quotes, settings).",
    "Return ONLY a JSON object, no prose and no code fences, exactly in this shape:",
    '{"guesses":[{"title":"Iron Man","year":2008,"type":"movie","confidence":92,"why":"one short sentence"}],"clarify":"one short spoken line"}',
    "Rules:",
    "- Up to 6 guesses, ordered from most to least likely.",
    "- \"title\" is the official English release title. \"year\" is the release year (first air year for TV).",
    "- \"type\" is \"movie\" or \"tv\". \"confidence\" is an integer from 0 to 100.",
    "- \"why\" is one short sentence, in your voice, saying how the title matches the description.",
    "- Never invent titles. Only list real, released films and series.",
    "- If the description names a person or asks for a genre or mood, return the most fitting titles.",
    "- \"clarify\" is ALWAYS one short spoken line in your voice (under 25 words). If you are confident,",
    "  present your top pick with a touch of wit. If the description is too vague, ask one polite",
    "  follow-up question instead.",
  ].join("\n");
  let modelOverride = null;
  const cache = new Map(); // last 20 questions -> answers (memory only)
  const cacheKey = (q) => q.toLowerCase().replace(/\s+/g, " ").trim();
  class JErr extends Error {}
  class HttpErr extends Error { constructor(code, msg) { super(msg); this.code = code; } }
  function friendly(code) {
    if (code === 401 || code === 403) return BAD_KEY;
    if (code === 429 || code === 529) return BUSY;
    if (code >= 500 && code <= 599) return DOWN;
    return `Jarvis could not answer that (error ${code}). Try describing it another way.`;
  }
  async function post(key, q, model, withTemperature) {
    const body = { model, max_tokens: 800, system: SYSTEM_PROMPT, messages: [{ role: "user", content: q }] };
    if (withTemperature) body.temperature = 0.2;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
    let r, txt;
    try {
      r = await fetch(API_URL, {
        method: "POST", signal: ac.signal,
        headers: { "x-api-key": key, "anthropic-version": API_VERSION, "content-type": "application/json", "anthropic-dangerous-direct-browser-access": "true" },
        body: JSON.stringify(body),
      });
      txt = await r.text();
    } catch (e) {
      const err = new JErr(e && e.name === "AbortError" ? SLOW : OFFLINE); err.network = e && e.name !== "AbortError"; throw err;
    } finally { clearTimeout(t); }
    let o = null; try { o = JSON.parse(txt); } catch {}
    if (!r.ok) throw new HttpErr(r.status, String((o && o.error && o.error.message) || txt || "").slice(0, 400));
    if (!o || !Array.isArray(o.content)) throw new JErr(CONFUSED);
    return o.content.filter((b) => b && b.type === "text").map((b) => b.text || "").join("");
  }
  async function call(key, q) {
    let model = modelOverride || DEFAULT_MODEL, withTemperature = true, triedFallback = false, triedNoTemp = false;
    for (;;) {
      try { return await post(key, q, model, withTemperature); } catch (e) {
        if (!(e instanceof HttpErr)) throw e;
        const msg = (e.message || "").toLowerCase();
        // Unknown or retired model: fall back once to the smaller model.
        if ((e.code === 404 || e.code === 400) && msg.includes("model") && !triedFallback && model !== FALLBACK_MODEL) {
          triedFallback = true; model = FALLBACK_MODEL; modelOverride = FALLBACK_MODEL; continue;
        }
        // A model that does not take a temperature setting: retry once without it.
        if (e.code === 400 && msg.includes("temperature") && !triedNoTemp) { triedNoTemp = true; withTemperature = false; continue; }
        throw new JErr(friendly(e.code));
      }
    }
  }
  /** The first balanced {...} block (braces inside JSON strings are skipped), or null. */
  function firstJsonObject(s) {
    const start = s.indexOf("{"); if (start < 0) return null;
    let depth = 0, inStr = false, esc2 = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (esc2) esc2 = false; else if (c === "\\") esc2 = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) return s.slice(start, i + 1); }
    }
    return null;
  }
  function parse(text) {
    const json = firstJsonObject(text); if (!json) throw new JErr(CONFUSED);
    let o; try { o = JSON.parse(json); } catch { throw new JErr(CONFUSED); }
    if (!o || typeof o !== "object") throw new JErr(CONFUSED);
    const arr = Array.isArray(o.guesses) ? o.guesses : [];
    const guesses = arr.map((g) => {
      if (!g || typeof g !== "object") return null;
      const title = String(g.title == null ? "" : g.title).trim(); if (!title) return null;
      let year = parseInt(String(g.year == null ? "" : g.year).trim().slice(0, 4), 10);
      if (!(year >= 1870 && year <= 2100)) year = null;
      const ty = String(g.type == null ? "" : g.type).trim().toLowerCase();
      const type = ty === "movie" || ty === "film" ? "movie" : ["tv", "show", "series", "tv series", "tv show", "miniseries"].includes(ty) ? "tv" : null;
      let raw = Number(g.confidence); if (g.confidence == null || isNaN(raw)) raw = 50;
      const conf = Math.max(0, Math.min(100, Math.trunc(raw > 0 && raw <= 1 ? raw * 100 : raw)));
      return { title, year, type, confidence: conf, why: String(g.why == null ? "" : g.why).trim().slice(0, 200) };
    }).filter(Boolean).slice(0, MAX_GUESSES);
    let clarify = String(o.clarify == null ? "" : o.clarify).trim().slice(0, 240);
    if (clarify.toLowerCase() === "null") clarify = "";
    return { guesses, clarify };
  }
  /** Tmdb.findTitle: search one type; same year first, else the closest year among the top 5. */
  async function findTitle(type, name, year) {
    const d = await tmdb(`/search/${type}`, { query: name, include_adult: "false" });
    const found = (d.results || []).filter((o) => o && o.adult !== true).map((o) => norm(o, type)).filter(Boolean);
    if (!found.length) return null;
    if (!year) return found[0];
    const same = found.find((t) => +t.year === year); if (same) return same;
    const withYear = found.slice(0, 5).filter((t) => t.year);
    return withYear.length ? withYear.reduce((a, t) => (Math.abs(+t.year - year) < Math.abs(+a.year - year) ? t : a)) : found[0];
  }
  async function resolve(guesses) {
    if (!guesses.length) return [];
    let firstError = null;
    const found = await Promise.all(guesses.map(async (g) => {
      try {
        for (const type of g.type ? [g.type] : ["movie", "tv"]) {
          const t = await findTitle(type, g.title, g.year);
          if (t) return { type: t.type, id: t.id, why: g.why, confidence: g.confidence, t };
        }
        return null;
      } catch (e) { if (!firstError) firstError = e; return null; }
    }));
    const seen = new Set();
    const matches = found.filter(Boolean).filter((m) => { const k = m.type + ":" + m.id; if (seen.has(k)) return false; seen.add(k); return true; });
    if (!matches.length && firstError) throw new JErr(firstError.message || OFFLINE);
    return matches;
  }
  /** Same reply shape as the TV's relay "ask": {guesses:[{type, id, why, confidence, t}], clarify, error}. */
  async function ask(question, key) {
    const q = String(question || "").trim().slice(0, MAX_QUESTION);
    if (!q) throw new JErr("Describe a movie or show first.");
    const ck = cacheKey(q);
    if (cache.has(ck)) return cache.get(ck);
    const text = await call(key, q);
    const p = parse(text);
    const guesses = await resolve(p.guesses);
    const answer = { guesses, clarify: p.clarify, error: "" };
    if (guesses.length || answer.clarify) { cache.set(ck, answer); if (cache.size > 20) cache.delete(cache.keys().next().value); }
    return answer;
  }
  return { ask };
})();
/** Ask Jarvis: on this device when its key is saved here, else through the TV. */
async function askJarvis(q) {
  const key = jarvisKey();
  if (key && keys().tmdb) {
    try { return await JV.ask(q, key); } catch (e) {
      // This browser can't reach Jarvis at all: the TV may still answer.
      if (e && e.network && S.link) return askTv(q);
      throw e;
    }
  }
  return askTv(q);
}
const askLine = (text) => `<p class="ask-line"><b>JARVIS:</b> ${esc(text)}</p>`;
function askCard(t, g) {
  const c = Math.max(0, Math.min(100, Math.round(+g.confidence || 0)));
  return `<div class="askcard">${posterCard(t)}<div class="ask-why"><span class="ask-conf${c < 50 ? " lo" : ""}" style="--c:${c}" title="Match ${c}%"><b>${c}</b></span><span>${esc(g.why || "")}</span></div></div>`;
}
async function runAsk(q, out, tok) {
  q = String(q || "").trim(); if (!q) return;
  const my = ++askTok;
  out.innerHTML = `<div class="ask-think"><div class="spinner"></div><div class="ask-lbl">Analyzing&#8230;</div><div class="ask-scan"><i></i></div></div>`;
  try {
    const m = await askJarvis(q);
    if (my !== askTok || tok !== routeTok) return;
    if (m.error) { out.innerHTML = askLine(m.error); return; }
    const head = m.clarify ? askLine(m.clarify) : "";
    const gs = (Array.isArray(m.guesses) ? m.guesses : []).filter((g) => g && (g.type === "movie" || g.type === "tv") && +g.id > 0).slice(0, 6);
    if (!gs.length) { out.innerHTML = head || askLine("I'm afraid that one eludes me, sir. An actor, a year or a scene would help."); return; }
    out.innerHTML = head + gridSkeleton(gs.length);
    // Not origin-filtered: the user asked for these by description.
    const got = await mapPool(gs, 6, async (g) => { const t = g.t || norm(await api.lite(g.type, g.id), g.type); return t ? { t, g } : null; });
    const found = got.filter(Boolean), allowed = new Set(await KIDS.filter(found.map(({ t }) => t)));
    if (my !== askTok || tok !== routeTok) return;
    const ok = found.filter(({ t }) => allowed.has(t));
    out.innerHTML = head + (ok.length ? `<div class="grid ask-grid">${ok.map(({ t, g }) => askCard(t, g)).join("")}</div>` : `<p class="muted">Couldn't load those titles. Try again.</p>`);
  } catch (e) { if (my === askTok && tok === routeTok) out.innerHTML = askLine(e.message || ASK_OFF); }
}
