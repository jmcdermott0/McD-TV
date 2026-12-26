"use strict";
// Jarvis web app, settings-start.js. IPTV on demand, profiles, Settings, pairing, global actions, updates, install, start. Loaded last: it starts the app.
// One of the classic scripts that docs/app/index.html loads in order; they share one global scope, as when
// they were a single <script>. Top-level code here may only use what an earlier file or this file defines.
// const BUILD lives in index.html. Change it with: node tools/webtest/bump-build.mjs

// ---------- your IPTV provider's movies and shows (on demand) ----------
// The playlist link's Xtream Codes app API lists the provider's movies (get_vod_streams) and shows (get_series),
// most with a TMDB id. Read through the Jarvis relay only when a Sources page opens, then kept as a small index
// (TMDB id -> copies: id, name, file type) in IndexedDB for 24 hours. The index holds no login and no links:
// links are built from S.init.m3u_url when a source is listed, and they never go into the page, toasts or logs.
// The provider is plain http, so a player app (VLC, IINA, Infuse) plays them, like big files and live channels.
const IPTV_NAME = "Your IPTV provider";
const IPTV_ONE = "Your IPTV account plays one stream at a time. Stop Live TV or other playback, then try again.";
const IV = (() => {
  const DB = "jarvis-iptv", STORE = "kv", TTL = 24 * 3600e3, INFO_TTL = 6 * 3600e3;
  let mem = null, loading = null;
  const infos = new Map(); // series_id -> {at, eps: {season: [[id, episode_num, title, ext, height]]}}
  const acct = () => { try { return LV.xtreamOf(String((S.init && S.init.m3u_url) || "")); } catch { return null; } };
  const has = () => !!acct();
  /** A short hash of the account, so a new playlist link gets a new index. The login itself is not stored. */
  async function acctKey(x) { return [...(await sha(x.base + "|" + x.user + "|" + x.pass))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join(""); }
  function idb() {
    return new Promise((res, rej) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => { try { r.result.createObjectStore(STORE); } catch {} };
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error("blocked"));
        setTimeout(() => rej(new Error("slow")), 3000);
      } catch (e) { rej(e); }
    });
  }
  async function idbGet(k) {
    try {
      const db = await idb();
      return await new Promise((res) => { try { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch { res(null); } });
    } catch { return null; }
  }
  async function idbPut(k, v) {
    try { const db = await idb(); await new Promise((res) => { try { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(v, k); t.oncomplete = t.onerror = t.onabort = () => res(); } catch { res(); } }); } catch {}
  }
  /** One app API call through the relay. Errors never carry the link (it holds the login). */
  async function call(x, action, extra, ms) {
    const api = `${x.base}/player_api.php?username=${encodeURIComponent(x.user)}&password=${encodeURIComponent(x.pass)}&action=${action}${extra || ""}`;
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms || 60000);
    try {
      const r = await iptvRelayFetch("?u=" + encodeURIComponent(api), { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!r.ok) throw 0;
      return await r.json();
    } catch { throw new Error("IPTV library not reachable"); } finally { clearTimeout(t); }
  }
  const tmdbOf = (o) => { const t = String(o && o.tmdb != null ? o.tmdb : "").trim(); return /^[1-9]\d{0,9}$/.test(t) ? t : ""; };
  const extOf = (e, d) => { const s = String(e || "").trim().toLowerCase(); return /^[a-z0-9]{2,5}$/.test(s) ? s : d; };
  const idOf = (v) => { const s = String(v == null ? "" : v).trim(); return /^\d{1,12}$/.test(s) ? s : ""; };
  /** The index for the saved playlist: {k, at, m: {tmdb: [[id, name, ext]]}, s: {tmdb: [[series_id, name]]}, nm, ns}. */
  function index() {
    const x = acct(); if (!x) return Promise.resolve(null);
    if (loading) return loading;
    loading = (async () => {
      const k = await acctKey(x);
      if (mem && mem.k === k && Date.now() - mem.at < TTL) return mem;
      const saved = await idbGet("index");
      if (saved && saved.k === k && Date.now() - saved.at < TTL && saved.m && saved.s) return (mem = saved);
      let vod = null, ser = null;
      await Promise.all([call(x, "get_vod_streams").then((v) => { vod = v; }, () => {}), call(x, "get_series").then((v) => { ser = v; }, () => {})]);
      if (!Array.isArray(vod) && !Array.isArray(ser)) throw new Error("IPTV library not reachable");
      const m = {}, s = {};
      for (const o of Array.isArray(vod) ? vod : []) {
        const t = tmdbOf(o), id = o && idOf(o.stream_id); if (!t || !id) continue;
        (m[t] || (m[t] = [])).push([id, String(o.name || "").trim().slice(0, 120), extOf(o.container_extension, "mp4")]);
      }
      for (const o of Array.isArray(ser) ? ser : []) {
        const t = tmdbOf(o), id = o && idOf(o.series_id); if (!t || !id) continue;
        (s[t] || (s[t] = [])).push([id, String(o.name || "").trim().slice(0, 120)]);
      }
      const whole = Array.isArray(vod) && Array.isArray(ser);
      const out = { k, at: whole ? Date.now() : Date.now() - TTL + 5 * 60000, m, s, nm: Array.isArray(vod) ? vod.length : 0, ns: Array.isArray(ser) ? ser.length : 0 };
      vod = ser = null; // the big lists go; only the index stays
      mem = out;
      if (out.nm && out.ns) idbPut("index", out); // a partial list is not kept: the next page tries again
      return out;
    })().finally(() => { loading = null; });
    return loading;
  }
  /** get_series_info, compact, 6 hours in memory. */
  async function seriesInfo(x, sid) {
    const c = infos.get(sid);
    if (c && Date.now() - c.at < INFO_TTL) return c.eps;
    const d = await call(x, "get_series_info", "&series_id=" + sid, 30000);
    const eps = {};
    const all = d && d.episodes && typeof d.episodes === "object" ? d.episodes : {};
    for (const [sk, arr] of Object.entries(all)) {
      if (!Array.isArray(arr)) continue;
      for (const e of arr) {
        const id = e && idOf(e.id); if (!id) continue;
        const sn = e.season != null && isFinite(+e.season) ? +e.season : +sk;
        const h = e.info && e.info.video && +e.info.video.height || 0;
        (eps[sn] || (eps[sn] = [])).push([id, e.episode_num != null && isFinite(+e.episode_num) ? +e.episode_num : -1, String(e.title || "").trim().slice(0, 120), extOf(e.container_extension, "mp4"), h]);
      }
    }
    infos.set(sid, { at: Date.now(), eps });
    if (infos.size > 40) infos.delete(infos.keys().next().value);
    return eps;
  }
  const resOfName = (n) => /(?:^|[^a-z0-9])(?:4k|uhd|2160p?)(?![a-z0-9])/i.test(n) ? "4K" : /(?:^|[^a-z0-9])(?:fhd|1080p?)(?![a-z0-9])/i.test(n) ? "1080p" : "";
  const resOfHeight = (h) => h >= 1600 ? "4K" : h >= 900 ? "1080p" : h >= 650 ? "720p" : h > 0 ? "SD" : "";
  const RANK = { "4K": 4, "1080p": 3, "720p": 2, SD: 1 };
  function src(x, kind, id, ext, title, resolution, season, episode) {
    return { addon: IPTV_NAME, name: IPTV_NAME, title, iptv: true, resolution, ext,
      url: `${x.base}/${kind}/${encodeURIComponent(x.user)}/${encodeURIComponent(x.pass)}/${id}.${ext}`,
      infoHash: null, fileIdx: null, quality: resolution || "Unknown", sizeText: "", sizeGb: 0, cached: true,
      season: season == null ? null : season, episode: episode == null ? null : episode };
  }
  /** Best first: highest resolution (slow connection: 4K last), then the provider's order. */
  function rank(list, slow) {
    const r = (s) => { const v = RANK[s.resolution] || 0; return slow && v === 4 ? -1 : v; };
    return list.map((s, i) => [s, i]).sort((a, b) => (r(b[0]) - r(a[0])) || (a[1] - b[1])).map((p) => p[0]);
  }
  /** Copies of this title (TMDB id) in the provider's library, as sources. Episodes match episode_num, then SxxEyy. */
  async function sources(type, tmdbId, season, episode, slow) {
    S.iptvReport = "";
    const x = acct(); if (!x || !tmdbId) return [];
    let ix;
    try { ix = await index(); } catch { S.iptvReport = "failed"; return []; }
    if (!ix) return [];
    S.iptvReport = "ok";
    const t = String(tmdbId);
    if (type !== "tv") return rank((ix.m[t] || []).slice(0, 12).map(([id, name, ext]) => src(x, "movie", id, ext, name, resOfName(name))), slow);
    const shows = (ix.s[t] || []).slice(0, 4);
    const rx = new RegExp(`s0*${season}\\s*e0*${episode}(?!\\d)`, "i");
    const per = await Promise.all(shows.map(async ([sid, sname]) => {
      let eps; try { eps = await seriesInfo(x, sid); } catch { return null; }
      const arr = eps[season] || [];
      const e = arr.find((r) => r[1] === episode) || arr.find((r) => rx.test(r[2]));
      return e ? src(x, "series", e[0], e[3], (e[2] || sname) + "", resOfHeight(e[4]) || resOfName(sname), season, episode) : null;
    }));
    return rank(per.filter(Boolean), slow);
  }
  /** Settings > Check network: how big the library is. */
  async function counts() { const ix = await index(); return ix ? { movies: ix.nm, shows: ix.ns } : null; }
  return { has, index, sources, counts, kv: { get: idbGet, put: idbPut }, reset() { mem = null; infos.clear(); } };
})();
/** Hand a link to a player app (one place, so the web tests can watch it). */
function openApp(link) { location.href = link; }
/** The player-app link for an IPTV file. IINA introduces itself as VLC, as for live channels. */
const iptvAppLink = (app, url) => extUrl(app, url) + (app === "iina" ? "&mpv_user-agent=" + encodeURIComponent(LIVE_UA) : "");

// ---------- Who's watching? ----------
function renderProfiles(v, next) {
  setActive("");
  v.innerHTML = `<div class="page" style="text-align:center"><h1 style="margin-top:20px">Who's watching?</h1>
    <p class="muted">Each profile has its own watchlist, favorites and Continue Watching, the same as on your TV.</p>
    <div class="who">${profiles().map((p) => `<button type="button" class="${p.id === S.profile ? "cur" : ""}" data-act="pickprofile" data-pid="${p.id}" data-next="${esc(next || "")}">
      ${pavHTML(p)}<b>${esc(p.name)}</b><small>${p.id === KIDS_PID ? "Family picks" : p.id === S.profile ? "Watching now" : "&nbsp;"}</small></button>`).join("")}</div>
    ${S.link ? "" : `<p class="muted">Link your TV to see your profile names and lists. <a href="#/pair" style="color:var(--bright)">How to link</a></p>`}</div>`;
  const first = $(".who button.cur", v) || $(".who button", v);
  if (first && matchMedia("(min-width:900px)").matches) first.focus({ preventScroll: true });
}

// ---------- Settings ----------
// An overview of every setting with its status, and one page per category (#/settings/<id>). On wide screens the
// category list stays on the left. Keys and tokens that are already saved show as status, never as empty boxes:
// a box to paste a new one opens only after "Replace" (or "Add" when none is set). Storage keys are unchanged, so
// nothing set up before has to be entered again.
const SET_CATS = [
  ["tvs", "Your TVs"], ["profile", "Profile"], ["rd", "Real-Debrid"], ["playback", "Playback"],
  ["addons", "Addons"], ["keys", "Keys"], ["house", "House and devices"], ["help", "Help"],
];
// When each key last worked on this device: {tmdb, rdt, rdc} in ms. Written at most once a minute per key.
const VERIFIED_KEY = "mcdtv_web_verified";
const verifiedMem = {};
function verifiedAt(k) { const o = readJSON(VERIFIED_KEY) || {}; return +o[k] || 0; }
function stampOk(k) {
  const now = Date.now();
  if (now - (verifiedMem[k] || 0) < 60000) return;
  verifiedMem[k] = now;
  const o = readJSON(VERIFIED_KEY) || {}; o[k] = now; LS.set(VERIFIED_KEY, JSON.stringify(o));
}
function agoText(t) {
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  const d = Math.round(s / 86400); return d + (d === 1 ? " day ago" : " days ago");
}
const verifiedText = (k) => verifiedAt(k) ? "Last worked " + agoText(verifiedAt(k)) + "." : "";
const pill = (ok, text) => `<span class="pill ${ok ? "ok" : "no"}">${esc(text)}</span>`;
/** A label and value line. [value] is HTML. */
const kv = (label, value) => `<div class="kv"><span class="muted">${esc(label)}</span><span>${value}</span></div>`;
/** A box that opens only on request ("Replace key"), for pasting a new secret. Nothing is filled in. */
const replaceBox = (summary, inner, open) => `<details class="replace"${open ? " open" : ""}><summary class="btn small">${esc(summary)}</summary><div class="rowf" style="margin-top:10px">${inner}</div></details>`;
function statusHTML() {
  if (!S.link) return `<span class="pill no">Not linked</span>`;
  const m = { online: ["ok", "TV online"], connecting: ["", "Connecting"], offline: ["no", "TV not answering"], none: ["no", "Not linked"] }[S.status] || ["", S.status];
  if (linkedTvName()) m[1] = m[1].replace("TV", "").trim().replace(/^./, (c) => c.toUpperCase()) || "Online";
  return `<span class="pill ${m[0]}">${m[1]}</span>`;
}
const oName = { no_asia: "Hide Asian-made titles", us: "Made in the US only", all: "All countries" };
/** One line of status for each category in the overview. */
function setSummary(id) {
  const k = keys();
  switch (id) {
    case "tvs": return S.link ? (linkedTvName() || "Linked") + " · " + ({ online: "online", connecting: "connecting", offline: "not answering" }[S.status] || "linked") : "Not linked";
    case "profile": return S.profile ? "Watching as " + profileName(S.profile) : "Not chosen";
    case "rd": return rdHere() ? "Connected on this device" : rdViaTv() ? "Connected through your TV" : "Not connected";
    case "playback": return (extPref() === "ask" ? "Ask each time" : EXT_NAME[extPref()] || "VLC") + " · Quality " + QUALITY_NAME[qualityMode()] + " · " + (S.originPref ? oName[S.originPref] : "Titles as on the TV");
    case "addons": { const tv = ((S.init && S.init.addon_urls) || []).filter(okUrl).length, mine = myAddons().length;
      return (tv ? tv + " from your TV" : "None from your TV") + (mine ? ", " + mine + " added here" : ""); }
    case "keys": return "TMDB " + (k.fromTv ? "from your TV" : S.manualTmdb ? "saved here" : "not set") + " · Ask Jarvis " + (jarvisKey() ? "ready" : jarvisLocalOn() ? "on" : "through the TV");
    case "house": return RC.ready() ? "Connected to your house" : "Codes, invites and install";
    case "help": return "Check network, recent errors";
  }
}
function setCatOk(id) {
  switch (id) {
    case "tvs": return !!S.link;
    case "rd": return rdAvailable();
    case "keys": return !!keys().tmdb;
    case "house": return RC.ready();
    default: return null;
  }
}
// The overview's order: you, where titles come from, this house's devices, help.
const SET_GROUPS = [["You", ["profile", "playback"]], ["Sources and keys", ["rd", "addons", "keys"]], ["TVs and phones", ["tvs", "house"]], ["Help", ["help"]]];
function setListHTML(cur) {
  const row = (id) => {
    const ok = setCatOk(id), name = SET_CATS.find((c) => c[0] === id)[1];
    return `<a class="srow${id === cur ? " on" : ""}" href="#/settings/${id}"${id === cur ? ' aria-current="page"' : ""}>
      <span class="stext"><b>${esc(name)}</b><span class="muted">${esc(setSummary(id))}</span></span>
      ${ok === null ? "" : `<span class="sdot ${ok ? "ok" : "no"}" aria-hidden="true"></span>`}<span class="chev" aria-hidden="true">›</span></a>`;
  };
  return `<input type="search" id="setQ" placeholder="Search settings" aria-label="Search settings" autocomplete="off" enterkeyhint="search">
    <div id="setHits" class="slist hidden" role="status"></div>
    <nav class="slist" id="setNav" aria-label="Settings">${SET_GROUPS.map(([h, ids]) => `<h2>${esc(h)}</h2>${ids.map(row).join("")}`).join("")}</nav>`;
}
/** Every page's contents, by id. */
const SET_PAGES = {
  tvs: () => setTvsHTML(), profile: () => setProfileHTML(), rd: () => `<div id="rdPanel">${rdPanelHTML()}</div>`, playback: () => setPlaybackHTML(),
  addons: () => `<section class="sgroup"><h2>Addons on this device</h2>${addonPanelHTML()}</section>`, keys: () => setKeysHTML(), house: () => setHouseHTML(), help: () => setHelpHTML(),
};
/** Search reads the pages themselves, so a new setting is found without being listed anywhere. One entry per section. */
function setIndex() {
  const out = [];
  for (const [id, name] of SET_CATS) {
    const t = document.createElement("template"); t.innerHTML = SET_PAGES[id]();
    const secs = [...t.content.querySelectorAll("section")];
    for (const x of secs.length ? secs : [t.content.firstElementChild]) {
      if (!x) continue;
      const h = x.querySelector("h2"), label = h ? h.textContent.trim() : name;
      out.push({ id, name, label, title: (name + " " + label).toLowerCase(), text: x.textContent.replace(/\s+/g, " ").toLowerCase() });
    }
  }
  return out;
}
let setGo = ""; // the section a search result opens on
function setSearch(q, v) {
  const box = $("#setHits", v), nav = $("#setNav", v), ws = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  box.classList.toggle("hidden", !ws.length); nav.classList.toggle("hidden", !!ws.length);
  if (!ws.length) { box.innerHTML = ""; return; }
  const hit = setIndex().map((e) => ({ e, r: ws.every((w) => e.title.includes(w)) ? 0 : e.text.includes(ws.join(" ")) ? 1 : ws.every((w) => e.title.includes(w) || e.text.includes(w)) ? 2 : 3 })).filter((x) => x.r < 3).sort((a, b) => a.r - b.r);
  box.innerHTML = hit.length ? hit.map(({ e }) => `<a class="srow" href="#/settings/${e.id}" data-go="${esc(e.label)}"><span class="stext"><b>${esc(e.label)}</b><span class="muted">${esc(e.name)}</span></span><span class="chev" aria-hidden="true">›</span></a>`).join("")
    : `<p class="muted">Nothing in Settings matches. Try another word.</p>`;
}
function setTvsHTML() {
  return `<section class="sgroup"><h2>This browser's TV</h2>
      ${kv("Status", `<span id="setStatus">${statusHTML()}</span>`)}
      ${S.link ? `${linkedTvName() ? kv("TV", `<b>${esc(linkedTvName())}</b> <span class="muted">${esc(tvDetail(linkedTv()))}</span>`) : ""}
        <p class="muted" data-now="${esc(S.link.id)}">${esc(nowText(S.link.id))}</p>
        <div class="rowf"><button class="btn small" data-act="retry">Refresh from TV</button><a class="btn small" href="../#${S.link.id}.${S.link.key}">Control page</a><button class="btn small" data-act="copylink">Copy link</button></div>`
      : `<p class="muted">Not linked. <a href="#/pair" style="color:var(--bright)">How to link your TV</a></p>`}
    </section>
    <section class="sgroup"><h2>All your TVs</h2>
      <p class="muted">Play on TV, Open on TV and Watchlist go to the TV picked here, encrypted, through the same relay as the Control page. Name each TV in its Settings or on the Control page.</p>
      <div class="rowf"><button class="btn small" data-act="findtvs" id="findTvBtn">Find my TVs</button></div>
      <ul class="netlist" id="tvFound" aria-live="polite">${tvFoundHTML(tvFindLast)}</ul>
    </section>
    <section class="sgroup"><h2>${S.link ? "Link a different TV" : "Link a TV"}</h2>
      <p class="muted">Paste the Jarvis link from a TV's Phone &amp; Computer Setup page.</p>
      ${replaceBox(S.link ? "Paste a link" : "Paste a Jarvis link", `<input id="pasteLink" type="text" placeholder="https://jmcdermott0.github.io/McD-TV/#…" autocomplete="off" aria-label="Jarvis link"><button class="btn small primary" data-act="paste">Link</button>`, !S.link)}
    </section>
    ${S.link ? `<section class="sgroup danger"><h2>Unlink</h2><p class="muted">This browser stops sending to your TV. The TV and its settings stay as they are.</p>
      <div class="rowf"><button class="btn small danger" data-act="unpair">Unlink this browser</button></div></section>` : ""}`;
}
function setProfileHTML() {
  return `<section class="sgroup"><h2>Who's watching here</h2>
    <p class="muted">Watchlist, favorites and Continue Watching here are ${S.profile ? `<b style="color:#fff">${esc(profileName(S.profile))}</b>'s` : "the chosen profile's"}, the same as on the TV. Switching here doesn't change the TV.</p>
    <div class="profrow" style="margin-top:10px">${profiles().map((p) => `<button class="btn small${p.id === S.profile ? " primary" : ""}" data-act="setprofile" data-pid="${p.id}"${p.id === S.profile ? ' aria-current="true"' : ""}>${esc(p.name)}</button>`).join("")}</div>
  </section>
  <section class="sgroup"><h2>Profile photos</h2>
    <p class="muted">A photo shows in the profile circle here and on your TVs. Jarvis makes it small and keeps it on this device and your TVs only. It goes to your TV encrypted and is never uploaded anywhere else.</p>
    <ul class="phlist" id="photoList">${profiles().map((p) => `<li data-pid="${p.id}">${pavHTML(p)}<b>${esc(p.name)}</b><span class="rowf">${PH.get(p.id)
      ? `<button class="btn small" data-act="photopick" data-pid="${p.id}">Change</button><button class="btn small danger" data-act="photodel" data-pid="${p.id}">Remove</button>`
      : `<button class="btn small" data-act="photopick" data-pid="${p.id}">Choose photo</button>`}</span></li>`).join("")}</ul>
    ${S.link ? "" : `<p class="muted">Link your TV to show the photos there too.</p>`}
    <input type="file" accept="image/*" id="photoIn" class="vh" tabindex="-1" aria-hidden="true">
  </section>`;
}
function setPlaybackHTML() {
  const o = S.init && S.init.origin_filter;
  return `<section class="sgroup"><h2>Player app</h2>
      <p class="muted">Browsers can't play MKV files or DTS and Dolby sound. Jarvis hands those to this app. ${isMac ? `On a Mac: IINA, free at <a href="https://iina.io" target="_blank" rel="noopener">iina.io</a>.` : "VLC is free on the App Store. Infuse also works for movies and shows (it starts where you left off), but most files need Infuse Pro. Live TV channels always open in VLC."}</p>
      <div class="rowf">${extPrefSelect("extPrefSet")}</div>
      ${isPhoneApple ? `<label for="hereSel" style="margin-top:14px;display:block">Live TV and your provider's movies open in</label>
      <select id="hereSel"><option value="">The player app</option><option value="1"${hereOn() ? " selected" : ""}>This iPhone, inside Jarvis</option></select>
      <p class="muted" style="margin-top:10px">Inside Jarvis: tap the picture, then X, to come back. MKV movies still open in the player app.</p>` : ""}</section>
    <section class="sgroup"><h2>Quality</h2>
      <label for="qualitySel">Video quality on this device</label>
      <select id="qualitySel" data-quality>${["auto", "4k", "1080"].map((v) => [v, QUALITY_NAME[v]]).map(([v, t]) => `<option value="${v}"${qualityMode() === v ? " selected" : ""}>${t}</option>`).join("")}</select>
      <p class="muted" style="margin-top:10px">Auto: if a 4K stream keeps freezing, Jarvis switches to 1080p on its own. Prefer 4K: stays on 4K. Max 1080p: never plays 4K when a 1080p copy is there.</p>
      <h3 style="margin-top:14px">Recent quality changes</h3>${(() => { const a = readJSON(QLOG_KEY); const l = Array.isArray(a) ? a.slice(0, 10) : [];
        return l.length ? `<ul class="qlog" id="qlog">${l.map((e) => `<li class="muted">${esc(qlogLine(e))}</li>`).join("")}</ul>` : `<p class="muted" id="qlog">None yet.</p>`; })()}</section>
    <section class="sgroup"><h2>Titles shown</h2>
      <label for="originSel">Countries</label>
      <select id="originSel">
        <option value="">Same as the TV${o ? " (" + esc(oName[o] || o) + ")" : ""}</option>
        <option value="no_asia">Hide Asian-made titles</option><option value="us">Made in the US only</option><option value="all">All countries</option>
      </select>
      <p class="muted" style="margin-top:10px">Adult titles are never shown.</p></section>
    <section class="sgroup"><h2>Live TV guide</h2>
      <label class="switch"><input type="checkbox" id="gxOn" ${LS.get(GX_OFF) !== "1" ? "checked" : ""}> Guide for free channels</label>
      <p class="muted">Adds listings for free streaming channels your provider's guide skips, from the Roku and Plex guides. Your provider's guide does not change. This device only.</p></section>`;
}
function setKeysHTML() {
  const k = keys(), i = S.init || {};
  const tmdbState = k.fromTv ? pill(true, "Connected · from your TV") : S.manualTmdb ? pill(true, "Saved on this device") : pill(false, "Not set");
  const mdbState = i.mdblist_key ? pill(true, "Connected · from your TV") : S.manualMdb ? pill(true, "Saved on this device") : pill(false, "Not set");
  return `<section class="sgroup"><h2>TMDB</h2>
      ${kv("Status", tmdbState)}
      ${verifiedAt("tmdb") && k.tmdb ? kv("Checked", esc(verifiedText("tmdb"))) : ""}
      <p class="muted">Posters and title info. ${k.fromTv ? "Your TV sends its key, so nothing is needed here." : "The TV sends its key when it answers. You can also keep your own free key from themoviedb.org on this device."}</p>
      ${replaceBox(S.manualTmdb ? "Replace key" : k.fromTv ? "Use my own key" : "Add key", `<input id="tmdbIn" type="password" placeholder="Paste TMDB key or read token" autocomplete="off" aria-label="TMDB key"><button class="btn small primary" data-act="savetmdb">Save</button>`)}
    </section>
    <section class="sgroup"><h2>MDBList</h2>
      ${kv("Status", mdbState)}
      <p class="muted">Optional. IMDb and Rotten Tomatoes scores.</p>
      ${replaceBox(S.manualMdb || i.mdblist_key ? "Replace key" : "Add key", `<input id="mdbIn" type="password" placeholder="Paste MDBList key" autocomplete="off" aria-label="MDBList key"><button class="btn small primary" data-act="savemdb">Save</button>`)}
    </section>
    <section class="sgroup"><h2>Ask Jarvis</h2>
      <label class="switch"><input type="checkbox" id="jvLocal" ${jarvisLocalOn() ? "checked" : ""}> Use Jarvis on this device without the TV</label>
      ${kv("Key", jarvisKey() ? pill(true, "Saved on this device") : pill(false, "Not on this device"))}
      <p class="muted">${jarvisLocalOn()
        ? (jarvisKey() ? "Your TV's Jarvis key is saved on this device, so Ask Jarvis works even when the TV is off." : S.link ? "The TV's Jarvis key will be saved on this device next time the TV answers. Add the key on the Control page if the TV has none." : "Link your TV to get its Jarvis key.")
        : "Off: Ask Jarvis goes through your TV, which needs to be on. No key is kept on this device."}</p>
    </section>
    ${S.manualTmdb || jarvisKey() ? `<section class="sgroup danger"><h2>Remove from this device</h2>
      <p class="muted">Only this device forgets the key. Your TV keeps its own.</p>
      <div class="rowf">${S.manualTmdb ? `<button class="btn small danger" data-act="cleartmdb">Remove my TMDB key</button>` : ""}${jarvisKey() ? `<button class="btn small danger" data-act="rmjarvis">Remove Jarvis key</button>` : ""}</div></section>` : ""}`;
}
function setHouseHTML() {
  return `<section class="sgroup"><h2>Connect with a code</h2>
      <p class="muted">${RC.ready() ? pill(true, "Connected to your house") + " This phone stays in sync with every TV, whichever ones are on." : "Keeps this phone in sync with every TV in the house, not just one, and opens Wall photos and calendars here."} On any TV: Settings &gt; Network &gt; Connect a phone. Type the code it shows here.</p>
      <div class="rowf"><input id="pairCode" inputmode="numeric" autocomplete="off" placeholder="8-digit code" maxlength="11" style="max-width:180px" aria-label="Code from your TV">
        <button class="btn small primary" data-act="paircode">Connect</button></div></section>
    ${RC.ready() ? `<section class="sgroup"><h2>Wall photos and calendars</h2>
      <p class="muted">Add or remove photos on the Wall TV and paste calendar links. It opens signed in: no code to remember.</p>
      <div class="rowf"><button class="btn small primary" data-act="wallpage">Open Wall photos and calendars</button></div></section>` : ""}
    <section class="sgroup"><h2>Add a TV</h2>
      <p class="muted">A new Jarvis TV shows an 8-digit code (it asks the first time, or Settings &gt; Network &gt; Join my other TVs on the TV). Type it here: the TV gets your profiles, settings and Real-Debrid.</p>
      <div class="rowf"><input id="addTvCode" inputmode="numeric" autocomplete="off" placeholder="8-digit code" maxlength="11" style="max-width:180px" aria-label="Code from the new TV">
        <button class="btn small primary" data-act="addtv">Add TV</button></div></section>
    <section class="sgroup"><h2>Set up another phone</h2>
      <p class="muted">Sends an invite with everything set up the way it is here: your TV link, sources, playlist, keys and player choice. They tap it and add Jarvis to their Home Screen. Only send it to people you'd hand your TV remote.</p>
      ${rdToken() ? `<label class="rowf" style="margin-top:10px;gap:8px;align-items:flex-start"><input type="checkbox" id="invTok" checked style="margin-top:4px">
        <span>Include my Real-Debrid API token, so movies and shows play inside Jarvis on their phone with no sign-in. <span class="muted">The invite then works like a password: send it only by text to someone in the house.</span></span></label>`
        : `<p class="muted" style="margin-top:8px">Tip: add your Real-Debrid API token in Settings &gt; Real-Debrid first, and the invite can carry it.</p>`}
      <div class="profrow" style="margin-top:10px">${profiles().map((p) => `<button class="btn small" data-act="invite" data-pid="${p.id}">Invite as ${esc(p.name)}</button>`).join("")}</div></section>
    <section class="sgroup"><h2>Install as an app</h2>
      <p class="muted">${isStandalone() ? "Jarvis is installed on this device. iPhone keeps the app's settings apart from Safari's. To bring your setup over: open Jarvis in Safari, go to Settings &gt; House and devices and tap Copy setup for the app, then paste it in Settings &gt; Your TVs here and tap Link." : "iPhone and iPad: in Safari, tap Share, then Add to Home Screen. Then tap Copy setup for the app below and paste it in the app's Settings &gt; Your TVs. (iPhone keeps the app's settings apart from Safari's.) Android and computers: use the browser menu and choose Install app."}</p>
      ${isStandalone() ? "" : `<div class="rowf"><button class="btn small primary" data-act="copysetup">Copy setup for the app</button></div>`}</section>`;
}
function setHelpHTML() {
  return `<section class="sgroup"><h2>Check network</h2>
      <p class="muted">Tests what Jarvis needs from this phone: TMDB, your addons, the Jarvis relay, the TV link and your TV. Use it when sources or posters don't load.</p>
      <div class="rowf"><button class="btn small primary" data-act="netcheck" id="netBtn">Check network</button></div>
      <ul class="netlist" id="netList" aria-live="polite"></ul></section>
    <section class="sgroup"><h2>Recent errors</h2>
      <p class="muted">Problems Jarvis hit on this device, newest first. Links and keys are left out.</p>
      <ul class="netlist" id="errList"></ul>
      <div class="rowf" style="margin-top:10px"><button class="btn small" data-act="clearerrs" id="errClear">Clear</button></div></section>
    <section class="sgroup"><h2>About</h2>
      ${kv("Version", esc(BUILD))}
      <p class="muted">Jarvis web app. Browse on your phone or computer and send titles to your TV. Posters and info from TMDB.</p></section>`;
}
function renderSettings(v) {
  const { path } = parseRoute(), asked = path[0] === "settings" ? path[1] || "" : "";
  const wide = window.matchMedia && matchMedia("(min-width:900px)").matches;
  // Phones: the overview is the list. Wide screens: the list stays on the left and the first category shows.
  const cur = SET_CATS.some(([id]) => id === asked) ? asked : wide ? "tvs" : "";
  const name = (SET_CATS.find(([id]) => id === cur) || [])[1] || "";
  v.innerHTML = `<div class="page settings${cur ? " has-cat" : ""}">
    <div class="spane-list"><h1>Settings</h1>${setListHTML(cur)}</div>
    ${cur ? `<div class="spane-body"><a class="sback" href="#/settings">‹ Settings</a><h1>${esc(name)}</h1>${SET_PAGES[cur]()}</div>` : ""}
  </div>`;
  const sq = $("#setQ", v);
  sq.addEventListener("input", () => setSearch(sq.value, v));
  $("#setHits", v).addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    setGo = a.dataset.go;
    if (a.getAttribute("href") === location.hash) { e.preventDefault(); renderSettings(v); } // already on that page
  });
  if (setGo && cur) {
    const go = setGo, h = $$(".spane-body h2", v).find((x) => x.textContent.trim() === go); setGo = "";
    const sect = h && h.closest("section");
    if (sect) { sect.classList.add("found"); setTimeout(() => sect.scrollIntoView({ block: "center" }), 120); }
  }
  const os = $("#originSel", v); if (os) {
    os.value = S.originPref || "";
    os.addEventListener("change", (e) => { S.originPref = e.target.value; if (S.originPref) LS.set("mcdtv_web_origin", S.originPref); else LS.del("mcdtv_web_origin"); toast("Saved"); });
  }
  const hs = $("#hereSel", v); if (hs) hs.addEventListener("change", () => { if (hs.value) LS.set(HERE_KEY, "1"); else LS.del(HERE_KEY); toast("Saved", "ok"); });
  const gx = $("#gxOn", v); if (gx) gx.addEventListener("change", (e) => {
    if (e.target.checked) LS.del(GX_OFF); else LS.set(GX_OFF, "1");
    LV.guideExtra(e.target.checked);
    toast(e.target.checked ? "Guide for free channels on" : "Guide for free channels off");
  });
  const jl = $("#jvLocal", v); if (jl) jl.addEventListener("change", (e) => {
    if (e.target.checked) { LS.del(JLOCAL); if (S.link) askInit(); toast("Jarvis key will be saved on this device", "ok"); }
    else { LS.set(JLOCAL, "0"); LS.del(JKEY); toast("Jarvis key removed from this device"); }
    renderSettings(v);
  });
  const pl = $("#pasteLink", v); if (pl) pl.addEventListener("keydown", (e) => { if (e.key === "Enter") doPaste(); });
  drawErrs();
  // What every TV plays: one read of the house topic, cached a minute. The linked TV is heard live too.
  if (cur === "tvs" || !cur) nowFetchAll();
}
function drawErrs() {
  const ul = $("#errList"), btn = $("#errClear"); if (!ul) return;
  const a = errList();
  if (btn) btn.classList.toggle("hidden", !a.length);
  const when = (t) => { const d = new Date(+t || 0); return isNaN(d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  ul.innerHTML = a.length ? a.map((x) => `<li><span class="pill no">${x.n > 1 ? x.n + "x" : "Error"}</span>
    <div><b>${esc(x.m)}</b><span class="muted">${esc([when(x.t), x.h, x.w].filter(Boolean).join(" · "))}</span></div></li>`).join("")
    : `<li><span class="pill ok">OK</span><div><span class="muted">No errors recorded.</span></div></li>`;
}
// ---------- Settings > Check network ----------
// One request per service, each with a short time limit, all at once. Results name hosts only: addon links and
// keys are never shown. No polling: a second tap while it runs does nothing.
const NET_BLOCKED = "Blocked or not answering. A VPN or iCloud Private Relay may be blocking this. Turn them off for Wi-Fi and try again.";
let netRunning = false;
async function netProbe(url, ms, opts) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms || 6000);
  const t0 = Date.now();
  try { const r = await fetch(url, { cache: "no-store", ...(opts || {}), signal: ac.signal }); return { r, ms: Date.now() - t0 }; }
  catch (e) { return { err: ac.signal.aborted ? "timeout" : "network", ms: Date.now() - t0 }; }
  finally { clearTimeout(t); }
}
async function netCheck() {
  const ul = $("#netList"), btn = $("#netBtn");
  if (!ul || netRunning) return;
  netRunning = true; if (btn) btn.disabled = true;
  const host = (u) => { try { return new URL(u).host; } catch { return "addon"; } };
  const rows = [];
  const draw = () => { if (ul.isConnected) ul.innerHTML = rows.map((x) => `<li><span class="pill ${x.ok === true ? "ok" : x.ok === false ? "no" : ""}">${x.ok === true ? "OK" : x.ok === false ? "Fail" : "…"}</span>
    <div><b>${esc(x.name)}</b><span class="muted">${esc(x.note || "Checking…")}</span></div></li>`).join(""); };
  const job = (name, fn) => {
    const x = { name, ok: null, note: "" }; rows.push(x);
    return (async () => { try { Object.assign(x, await fn()); } catch { Object.assign(x, { ok: false, note: NET_BLOCKED }); } draw(); })();
  };
  const fail = (res, what) => res.err === "timeout" ? { ok: false, note: "No answer in time. " + NET_BLOCKED } : { ok: false, note: what || NET_BLOCKED };
  const jobs = [];
  jobs.push(job("TMDB (posters and info)", async () => {
    const k = keys().tmdb;
    if (!k) { const res = await netProbe(TMDB + "/configuration", 6000, { mode: "no-cors" }); return res.r ? { ok: true, note: "Reachable. No TMDB key on this device yet." } : fail(res); }
    const p = new URLSearchParams(); const headers = {};
    if (k.length > 40) headers.Authorization = "Bearer " + k; else p.set("api_key", k);
    const res = await netProbe(TMDB + "/configuration?" + p, 6000, { headers });
    if (!res.r) return fail(res);
    if (res.r.status === 401) return { ok: false, note: "Reachable, but the TMDB key was rejected. Check it in Settings > Keys." };
    return res.r.ok ? { ok: true, note: "Working (" + res.ms + " ms)." } : { ok: false, note: "TMDB answered with error " + res.r.status + ". Try again later." };
  }));
  const addons = addonUrls();
  if (!addons.length) rows.push({ name: "Addons", ok: false, note: "No addons on this device yet. Open Jarvis with a TV on, or add one in Settings > Addons." });
  addons.forEach((u) => jobs.push(job("Addon: " + host(u), async () => {
    const res = await netProbe(u, 8000);
    if (!res.r) return fail(res);
    if (res.r.status === 403 || res.r.status === 429) return { ok: false, note: "Refused (" + res.r.status + "). " + NET_BLOCKED };
    if (!res.r.ok) return { ok: false, note: "The addon answered with error " + res.r.status + ". It may be down. Try again later." };
    let name = ""; try { name = String((await res.r.json()).name || "").trim(); } catch { return { ok: false, note: "The addon answered, but not with a manifest. Check its link." }; }
    return { ok: true, note: (name ? name + ": " : "") + "working (" + res.ms + " ms)." };
  })));
  // The relay's home page: a plain static file, no function call. no-cors: only "can this phone reach it" matters.
  jobs.push(job("Jarvis relay (Real-Debrid, house sync)", async () => {
    const res = await netProbe(JARVIS_RELAY + "/", 6000, { mode: "no-cors" });
    return res.r ? { ok: true, note: "Reachable (" + res.ms + " ms)." } : fail(res);
  }));
  if (rdHere()) jobs.push(job("Real-Debrid on this device", async () => {
    try { await rdCall("GET", "/user"); return { ok: true, note: "Signed in and working." }; }
    catch (e) { return { ok: false, note: e.message || NET_BLOCKED }; }
  }));
  // Your IPTV provider's on-demand library (through the relay; the 24-hour index when it is fresh).
  if (IV.has()) jobs.push(job("IPTV movies and shows", async () => {
    let c = null; try { c = await IV.counts(); } catch {}
    if (!c) return { ok: false, note: "Couldn't load your IPTV provider's library. Try again in a minute." };
    const n = (x) => Number(x || 0).toLocaleString("en-US");
    return c.movies || c.shows ? { ok: true, note: `${n(c.movies)} movies, ${n(c.shows)} shows.` } : { ok: false, note: "Your IPTV provider lists no movies or shows." };
  }));
  jobs.push(job("TV link (ntfy.sh)", async () => {
    const res = await netProbe(RELAY + "v1/health", 6000);
    if (!res.r) return fail(res);
    return res.r.ok ? { ok: true, note: "Reachable (" + res.ms + " ms)." } : { ok: false, note: "The TV link answered with error " + res.r.status + ". It may be busy. Try again in a minute." };
  }));
  if (S.link && S.key) jobs.push(job("Your TV", async () => (await tvAlive(6000))
    ? { ok: true, note: "Answering." }
    : { ok: false, note: "Not answering. Turn the TV on and open Jarvis. Real-Debrid on this device plays without the TV." }));
  draw();
  try { await Promise.all(jobs); } finally {
    netRunning = false; if (btn && btn.isConnected) btn.disabled = false;
    const bad = rows.filter((x) => x.ok === false).length;
    toast(bad ? bad + (bad === 1 ? " check failed" : " checks failed") : "Network looks good", bad ? "warn" : "ok");
  }
}

// ---------- moving setup between Safari and the Home Screen app ----------
// iPhone gives a Home Screen app its own storage, separate from Safari's. "Copy setup" packs this device's Jarvis
// settings into one link; pasting it in the other one restores them (TV link, Real-Debrid, addons, profile, keys).
const SETUP_KEYS = () => [LINK_KEY, INIT_KEY, PROFILE_KEY, PLISTS_KEY, JKEY, JLOCAL, RDC_KEY, RDT_KEY, ADDON_BAK, ADDON_MINE, EXT_KEY,
  "mcdtv_web_tmdb", "mcdtv_web_mdb", "mcdtv_web_origin"];
function setupLink() {
  const o = {};
  for (const k of SETUP_KEYS()) { const v = LS.get(k); if (v != null && v !== "") o[k] = v; }
  return location.origin + location.pathname + "#setup." + b64u.enc(new TextEncoder().encode(JSON.stringify(o)));
}
// An invite is a setup link for someone else's phone: everything except this device's Real-Debrid sign-in,
// with the profile they will watch as. Opening it in Safari sets that browser up; the Home Screen app then
// takes it with one tap (Paste invite), since iPhone keeps the app's storage apart from Safari's.
const INVITE_KEY = "mcdtv_web_invite", WELCOME_KEY = "mcdtv_web_welcome";
async function inviteLink(pid, withToken) {
  const o = {};
  // The Real-Debrid API token goes along only when ticked (then the invite is as good as your password).
  for (const k of SETUP_KEYS()) { if (k === RDC_KEY || (k === RDT_KEY && !withToken)) continue; const v = LS.get(k); if (v != null && v !== "") o[k] = v; }
  o[PROFILE_KEY] = pid;
  return (await shortInvite(o)) || location.origin + location.pathname + "#invite." + b64u.enc(new TextEncoder().encode(JSON.stringify(o)));
}
// Short invite: "#j.<id>.<key>". The setup is encrypted with <key> and kept on the Jarvis relay for 7 days
// (cloudflare/relay, /invite), so the link is short enough to text. Long links still work.
const INVITE_RELAY = JARVIS_RELAY + "/invite";
const SHORT_INV = /#j\.([A-Za-z0-9_-]{16,40})\.([A-Za-z0-9_-]{40,})/;
const isInvite = (t) => /#(setup|invite)\.[A-Za-z0-9_-]{20,}/.test(String(t || "")) || SHORT_INV.test(String(t || ""));
function applySetup(o) {
  if (!o || typeof o !== "object") return false;
  const allowed = new Set(SETUP_KEYS());
  for (const [k, v] of Object.entries(o)) if (allowed.has(k) && typeof v === "string") LS.set(k, v);
  return true;
}
function importSetup(text) {
  const m = /#(?:setup|invite)\.([A-Za-z0-9_-]+)/.exec(String(text || ""));
  if (!m) return false;
  let o;
  try { o = JSON.parse(new TextDecoder().decode(b64u.dec(m[1]))); } catch { return false; }
  return applySetup(o);
}
/** Long or short invite. A short one is fetched from the relay and decrypted here. */
async function importAny(text) {
  const m = SHORT_INV.exec(String(text || ""));
  if (!m) return importSetup(text);
  try {
    const r = await fetch(INVITE_RELAY + "?id=" + encodeURIComponent(m[1]), { cache: "no-store" });
    if (!r.ok) return false;
    const j = await r.json();
    return applySetup(await decrypt(j.v, await importKey(m[2])));
  } catch { return false; }
}
/** Stores [o] encrypted on the relay and returns the short link, or "" when the relay can't be reached. */
async function shortInvite(o) {
  try {
    const kb = crypto.getRandomValues(new Uint8Array(32)), k64 = b64u.enc(kb);
    const id = b64u.enc(crypto.getRandomValues(new Uint8Array(16)));
    const v = await encrypt(o, await importKey(k64));
    const r = await fetch(INVITE_RELAY, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify({ id, v }) });
    if (!r.ok) return "";
    return location.origin + location.pathname + "#j." + id + "." + k64;
  } catch { return ""; }
}
async function doPaste() {
  const inp = $("#pasteLink");
  if (inp && isInvite(inp.value)) {
    if (await importAny(inp.value)) { LS.set(WELCOME_KEY, "1"); toast("Setup copied to this app", "ok"); setTimeout(() => { location.hash = "#/welcome"; location.reload(); }, 600); }
    else toast("That setup link is damaged. Copy it again.", "warn");
    return;
  }
  const l = parseLink(inp && inp.value);
  if (!l) { toast("That doesn't look like a Jarvis link.", "warn"); return; }
  await pair(l); toast("Linked to your TV", "ok"); location.hash = "#/";
  route();
}

// ---------- Welcome (after an invite) ----------
const VLC_STORE = "https://apps.apple.com/app/vlc-media-player/id650377962";
function renderWelcome(v) {
  const who = S.profile ? profileName(S.profile) : "";
  if (!isStandalone()) {
    v.innerHTML = `<div class="page"><h1>Almost done${who ? ", " + esc(who) : ""}</h1>
      <div class="panel"><h2>Put Jarvis on your Home Screen</h2>
        <ol class="steps">
          <li>Tap <b>Copy invite</b> below.</li>
          <li>Tap the <b>Share</b> button at the bottom of Safari, then <b>Add to Home Screen</b>, then <b>Add</b>.</li>
          <li>Open <b>Jarvis</b> from your Home Screen and tap <b>Paste invite</b>.</li>
        </ol>
        <div class="rowf" style="margin-top:12px"><button class="btn primary" data-act="copyinvite">Copy invite</button></div>
      </div></div>`;
    return;
  }
  const tv = !!S.link, addons = addonUrls().length;
  const row = (ok, title, body) => `<div class="panel"><h2>${ok ? "&#10003; " : ""}${title}</h2>${body}</div>`;
  v.innerHTML = `<div class="page"><h1>Welcome${who ? ", " + esc(who) : ""}</h1>
    <p class="muted">Two quick things and Jarvis is ready on this phone.</p>
    ${row(tv && addons, "Your TV and sources", `<p class="muted">${tv ? "Linked to your TV" : "Not linked to a TV"}${addons ? ` with ${addons} source${addons === 1 ? "" : "s"}` : ""}.</p>`)}
    ${row(rdHere(), "1. Real-Debrid on this phone", `<div id="rdPanel">${rdPanelHTML()}</div>`)}
    ${row(false, "2. Get VLC (free)", `<p class="muted">Most movies and all live channels play in VLC. Install it once.</p>
      <div class="rowf" style="margin-top:10px"><a class="btn small primary" href="${VLC_STORE}" target="_blank" rel="noopener">Get VLC on the App Store</a></div>`)}
    <div class="actions"><button class="btn primary" data-act="welcomedone">Start watching</button></div></div>`;
}

// ---------- Pairing screen ----------
function renderPair(v) {
  const codeBox = `<div class="panel"><h2>Have a code from your TV?</h2><p class="muted">On any Jarvis TV: Settings &gt; Network &gt; Connect a phone. Type the code here.</p>
      <div class="rowf" style="margin-top:10px;gap:8px"><input id="pairCode" inputmode="numeric" autocomplete="off" placeholder="8-digit code" maxlength="11" style="max-width:180px">
        <button class="btn small primary" data-act="paircode">Connect</button></div></div>`;
  const inviteBox = codeBox + `<div class="panel"><h2>Got an invite?</h2><p class="muted">If someone sent you a Jarvis invite and you opened it in Safari, tap below. Jarvis sets itself up.</p>
      <div class="rowf" style="margin-top:10px"><button class="btn primary" data-act="pasteinvite">Paste invite</button></div></div>`;
  v.innerHTML = `<div class="page"><h1>${isStandalone() ? "Welcome to Jarvis" : "Link your TV"}</h1>${inviteBox}
    <div class="panel"><h2>Three steps</h2>
      <ol class="steps">
        <li>On the TV, open Jarvis and go to <b>Settings &gt; Addons &gt; Phone &amp; Computer Setup</b>.</li>
        <li>Scan the QR code with your phone's camera. The Jarvis Control page opens.</li>
        <li>On the Control page, tap <b>Open Jarvis web app</b>. This app opens linked to your TV, and remembers it next time.</li>
      </ol>
      <p class="muted">On a computer: on the Control page tap <b>Copy link</b>, then paste it here.</p>
      <label for="pasteLink">Jarvis link</label>
      <div class="rowf"><input id="pasteLink" type="text" placeholder="https://jmcdermott0.github.io/McD-TV/#…" autocomplete="off"><button class="btn small primary" data-act="paste">Link</button></div>
    </div>
    <div class="panel"><h2>No TV nearby?</h2><p class="muted">You can browse with your own free TMDB key. Play on TV needs a linked TV.</p>
      <a class="btn small" href="#/settings">Add a TMDB key</a></div></div>`;
  $("#pasteLink", v).addEventListener("keydown", (e) => { if (e.key === "Enter") doPaste(); });
}

// ---------- global actions ----------
document.addEventListener("click", async (e) => {
  const arr = e.target.closest(".arr");
  if (arr) { const sc = arr.parentElement.querySelector(".scroller"); if (sc) sc.scrollBy({ left: (arr.classList.contains("r") ? 1 : -1) * sc.clientWidth * 0.85, behavior: "smooth" }); return; }
  const tr = e.target.closest("#trailerBox"); if (tr) { playTrailer(); return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  e.preventDefault();
  const d = b.dataset, type = d.type, id = +d.id;
  switch (d.act) {
    case "play": {
      const cmd = { cmd: "play", type, id, name: d.name || "" };
      if (d.season) { cmd.season = +d.season; cmd.episode = +d.episode; }
      remote(cmd, "Sending to your TV…");
      break;
    }
    case "open": remote({ cmd: "open", type, id, name: d.name || "" }, "Opening on your TV…"); break;
    case "playhere": {
      const qs = d.season ? `?s=${+d.season}&e=${+d.episode}` : "";
      location.hash = `#/sources/${type}/${id}${qs}`;
      break;
    }
    case "wl": {
      if (!S.link) { toast("Link your TV first: open Settings in this app.", "warn"); return; }
      const on = !inWL(type, id);
      const pid = S.profile || "p1";
      const L = S.plists[pid] || (S.plists[pid] = { watchlist: [], favorites: [], continue: [], ts: 0 });
      const wl = (L.watchlist || []).filter((r) => !(r.type === type && +r.id === id));
      if (on) wl.unshift({ type, id });
      L.watchlist = wl; savePlists(); syncWL(); // optimistic
      const cmd = { cmd: "watchlist", type, id, on, name: d.name || "", poster: d.poster || "", backdrop: d.backdrop || "", year: d.year || "" };
      if (S.profile) cmd.profile = S.profile; // this profile's watchlist on the TV
      WLQ.send(cmd, pid);
      break;
    }
    case "trailer": playTrailer(); break;
    case "clearerrs": LS.del(ERR_KEY); drawErrs(); toast("Cleared"); break;
    case "applyupdate": applyUpdate(true); break;
    case "retry": askInit(); toast("Asking your TV…"); setStatus(S.link ? "connecting" : "none"); setTimeout(() => { if (!keys().tmdb) route(); }, 8500); break;
    case "reload": route(); break;
    case "paste": doPaste(); break;
    case "unpair": if (confirm("Unlink this browser from your TV?")) { unpair(); toast("Unlinked"); location.hash = "#/pair"; } break;
    case "copym3u": {
      const m3u = String((S.init && S.init.m3u_url) || "").trim();
      if (!m3u) break;
      try { await navigator.clipboard.writeText(m3u); toast("Playlist link copied", "ok"); } catch { prompt("Copy your playlist link:", m3u); }
      break;
    }
    case "findtvs": {
      const btn = $("#findTvBtn"), ul = $("#tvFound");
      if (btn) btn.disabled = true;
      if (ul) ul.innerHTML = `<li><span class="pill">…</span><span>Asking your TVs. This takes about 10 seconds.</span></li>`;
      const r = await findTvs();
      const ul2 = $("#tvFound"), btn2 = $("#findTvBtn");
      if (ul2) { ul2.innerHTML = tvFoundHTML(r); statusAt = 0; nowFetchAll(); }
      if (btn2) btn2.disabled = false;
      const p = $("#tvpick"); if (p && !p.classList.contains("hidden")) openTvPicker();
      if (!r.error && !r.tvs.length) toast(NO_TV, "warn");
      break;
    }
    case "usetv": {
      const t = tvsRead().find((x) => x.id === d.id) || (tvFindLast && tvFindLast.tvs.find((x) => x.id === d.id));
      if (!t) break;
      await useTv(t); toast("Play on TV now goes to " + tvListName(t), "ok");
      closeTvPicker();
      const ul = $("#tvFound"); if (ul) ul.innerHTML = tvFoundHTML(tvFindLast);
      break;
    }
    case "closepick": closeTvPicker(); break;
    case "wallpage": {
      // Open the tab first, while the tap still counts as a tap; the key comes from an async hash.
      const w = window.open("about:blank", "_blank");
      const k = await wallKey("upload");
      if (!k) { if (w) w.close(); toast("Connect this phone to your house first.", "warn"); break; }
      const url = JARVIS_WALL + "/#k=" + k;
      if (w) w.location.href = url; else location.href = url;
      break;
    }
    case "paircode": {
      const inp = $("#pairCode");
      const code = String((inp && inp.value) || "").replace(/\D/g, "");
      if (code.length !== 8) { toast("Type the 8 digits shown on the TV.", "warn"); break; }
      try {
        if (await connectWithCode(code)) { if (inp) inp.value = ""; toast("Connected to your house", "ok"); route(); }
        else toast("That code didn't work. Codes work once, for 15 minutes. Get a new one on the TV.", "warn");
      } catch { toast("Couldn't reach the Jarvis relay. Check your internet and try again.", "warn"); }
      break;
    }
    case "addtv": {
      const inp = $("#addTvCode");
      const code = String((inp && inp.value) || "").replace(/\D/g, "");
      if (code.length !== 8) { toast("Type the 8 digits shown on the TV.", "warn"); break; }
      const house = S.init && S.init.house;
      if (!house) { toast("Open Jarvis once while one of your TVs is on (it sends its house link), then try again.", "warn"); break; }
      try {
        // Same as the TV (app/.../data/HouseJoin.kt): topic and key come from the code.
        const topic = "mcdtv-join-" + [...await sha("jarvis-join|" + code)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
        const key = await crypto.subtle.importKey("raw", await sha("jarvis-join-key|" + code), "AES-GCM", false, ["encrypt", "decrypt"]);
        const r = await fetch(RELAY + topic, { method: "POST", body: await encrypt({ type: "house_invite", house, ts: Date.now() }, key) });
        if (!r.ok) throw new Error(String(r.status));
        if (inp) inp.value = "";
        toast("Sent. The TV joins in a few seconds.", "ok");
      } catch { toast("Couldn't reach the relay. Check your internet and try again.", "warn"); }
      break;
    }
    case "invite": {
      const tk = $("#invTok");
      const url = await inviteLink(d.pid, !!(tk && tk.checked));
      try {
        // The link goes in the text itself: Messages keeps it there (a separate "url" was sometimes dropped).
        if (navigator.share) await navigator.share({ text: "Tap to set up Jarvis on your phone: " + url });
        else { await navigator.clipboard.writeText(url); toast("Invite copied. Send it by text or email.", "ok"); }
      } catch (err) {
        if (err && err.name === "AbortError") break; // closed the share sheet
        try { await navigator.clipboard.writeText(url); toast("Invite copied. Send it by text or email.", "ok"); } catch { prompt("Copy this invite:", url); }
      }
      break;
    }
    case "copyinvite": {
      const url = LS.get(INVITE_KEY) || setupLink();
      try { await navigator.clipboard.writeText(url); toast("Invite copied. Now add Jarvis to your Home Screen.", "ok"); } catch { prompt("Copy this invite:", url); }
      break;
    }
    case "pasteinvite": {
      let t = "";
      try { t = await navigator.clipboard.readText(); } catch {}
      if (!isInvite(t)) t = prompt("Paste your Jarvis invite here:") || "";
      if (isInvite(t) && await importAny(t)) { LS.set(WELCOME_KEY, "1"); toast("Jarvis is set up", "ok"); setTimeout(() => { location.hash = "#/welcome"; location.reload(); }, 500); }
      else if (t) toast("That isn't a Jarvis invite. Open the invite in Safari and tap Copy invite.", "warn");
      break;
    }
    case "welcomedone": LS.del(WELCOME_KEY); location.hash = "#/"; break;
    case "copysetup": {
      const url = setupLink();
      try { await navigator.clipboard.writeText(url); toast("Setup copied. Open the Jarvis app, Settings > Your TVs, paste it and tap Link.", "ok"); }
      catch { prompt("Copy this setup link:", url); }
      break;
    }
    case "copylink": {
      const url = location.origin + location.pathname + "#" + S.link.id + "." + S.link.key;
      try { await navigator.clipboard.writeText(url); toast("Link copied. Open it on your other device.", "ok"); } catch { prompt("Copy this link:", url); }
      break;
    }
    case "savetmdb": {
      const val = $("#tmdbIn").value.trim(); if (!val) return;
      S.manualTmdb = val; LS.set("mcdtv_web_tmdb", val); tcache.clear(); toast("TMDB key saved", "ok"); renderSettings($("#view")); break;
    }
    case "setprofile": setProfile(d.pid); toast("Watching as " + profileName(d.pid), "ok"); renderSettings($("#view")); break;
    case "photopick": { const inp = $("#photoIn"); if (!inp || !PIDS.includes(d.pid)) break; inp.dataset.pid = d.pid; inp.value = ""; inp.click(); break; }
    case "photodel":
      if (PIDS.includes(d.pid) && confirm("Remove " + profileName(d.pid) + "'s photo here and on your TVs?")) {
        await PH.remove(d.pid); toast("Photo removed for " + profileName(d.pid), "ok"); renderSettings($("#view"));
      }
      break;
    case "pickprofile": {
      setProfile(d.pid);
      const next = d.next && d.next.startsWith("#/") && !d.next.startsWith("#/profiles") ? d.next : "#/";
      if (location.hash === next) route(); else location.hash = next;
      break;
    }
    case "addonadd": {
      let u = (($("#addonIn") || {}).value || "").trim().replace(/^stremio:\/\//i, "https://");
      if (!okUrl(u)) { toast("Paste the addon's https link", "warn"); break; }
      const list = myAddons(); if (!list.includes(u)) list.push(u);
      LS.set(ADDON_MINE, JSON.stringify(list)); S.streamCache.clear(); toast("Addon added on this device", "ok"); renderSettings($("#view"));
      break;
    }
    case "addondel": {
      const list = myAddons(); list.splice(+d.i, 1);
      LS.set(ADDON_MINE, JSON.stringify(list)); S.streamCache.clear(); toast("Addon removed from this device", "ok"); renderSettings($("#view"));
      break;
    }
    case "rdtsave": {
      const val = ($("#rdtIn") || {}).value || "";
      const t = val.trim();
      if (!/^[A-Za-z0-9]{20,80}$/.test(t)) { toast("That doesn't look like a Real-Debrid API token", "warn"); break; }
      const r = await rdFetch("GET", "rest/1.0/user", null, t).catch(() => null);
      if (!r || !r.ok) { toast("Real-Debrid didn't accept that token", "warn"); break; }
      LS.set(RDT_KEY, t); stampOk("rdt"); rdLoginUi(); toast("API token saved on this device", "ok");
      break;
    }
    case "netcheck": netCheck(); break;
    case "rdtclear": if (confirm("Remove the Real-Debrid API token from this device? You would need to paste it again to play inside Jarvis.")) { LS.del(RDT_KEY); rdLoginUi(); toast("API token removed from this device", "ok"); } break;
    case "rdverify": {
      const b = $("#rdVerify"); if (b) b.disabled = true;
      try { const u = await rdCall("GET", "/user"); toast("Real-Debrid works" + (u && u.username ? ": " + u.username : ""), "ok"); }
      catch (err) { toast(err.message || "Real-Debrid didn't answer", "warn"); }
      rdLoginUi(); break;
    }
    case "rdlogin": rdLoginStart().catch((err) => toast(err.message || "Real-Debrid didn't answer", "warn")); break;
    case "rdcancel": RDL.code = null; clearTimeout(RDL.timer); rdLoginUi(); break;
    case "rdout": if (confirm("Disconnect Real-Debrid on this device?")) { saveRdc(null); rdLoginUi(); toast("Real-Debrid disconnected on this device", "ok"); } break;
    case "rmjarvis": if (confirm("Remove the Jarvis key from this device? Ask Jarvis then goes through your TV.")) { LS.set(JLOCAL, "0"); LS.del(JKEY); toast("Jarvis key removed from this device", "ok"); renderSettings($("#view")); } break;
    case "homelive": LV.playFav(d.k); break;
    case "homegame": LV.playGame(d.id); break;
    case "contdel": CW.hide(type, id); onListsChanged(); toast(d.name + " is off Continue Watching on this device.", "ok", () => { CW.show(type, id); onListsChanged(); }); break;
    case "livehere": LV.here(+d.idx); break;
    case "lvrecent": LV.recent(+d.idx); break;
    case "lvpickhere": LV.pickHere(+d.idx); break;
    case "lvpickapp": LV.pickApp(+d.idx); break;
    case "lvpickdark": LV.pickDark(+d.idx); break;
    case "lvpickx": LV.pickClose(); break;
    case "live": LV.playIn(+d.idx, d.g || ""); break;
    case "lvtile": LV.tile(d.row, +d.n); break;
    case "lvfeeds": LV.feeds(d.g); break;
    case "lvkind": LV.kind(d.kind); break;
    case "lvazmore": LV.azMore(); break;
    case "livesec": LV.section(d.sec); break;
    case "livefav": LV.fav(+d.idx); break;
    case "livegame": LV.game(d.id); break;
    case "livemore": LV.more(); break;
    case "liveretry": LV.reset(); route(); break;
    case "dismisshint": { const h = $("#iosHint"); if (h) h.remove(); break; }
    case "cleartmdb": if (confirm("Remove your TMDB key from this device? Your TV's key still works when the TV answers.")) { S.manualTmdb = ""; LS.del("mcdtv_web_tmdb"); tcache.clear(); renderSettings($("#view")); } break;
    case "savemdb": {
      const val = $("#mdbIn").value.trim(); if (!val) return;
      S.manualMdb = val; LS.set("mcdtv_web_mdb", val); toast("MDBList key saved", "ok"); renderSettings($("#view")); break;
    }
  }
});
// ---------- updates ----------
// iPhone keeps a Home Screen app frozen in memory, so it can run an old version for days. When the app comes back
// to the screen, compare BUILD with the published page. A new version reloads at once only when nothing is going
// on. During playback, a source lookup, Real-Debrid sign-in or the hand-off question it waits: a small "Update
// ready" button shows instead, and the update applies on the next quiet moment (a page change or a return to the app).
let lastUpdateCheck = 0, updateReady = "";
function updateBusy() {
  const h = location.hash;
  if (/^#\/(play|sources)\//.test(h)) return "player"; // the in-app player, or a source lookup on the Sources page
  if ($("#lvPlayer")) return "live"; // Live TV playing in the app
  if ($("#hoAsk")) return "handoff"; // "Where did you stop?" is open
  if (RDL.code && Date.now() < RDL.until) return "rdlogin"; // waiting for Real-Debrid sign-in
  if ($$("video").some((x) => !x.paused && !x.ended)) return "video"; // a trailer or any other video
  const f = document.activeElement; if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return "typing";
  return "";
}
function applyUpdate(force) {
  if (!updateReady) return false;
  if (!force && updateBusy()) { showUpdateChip(); return false; }
  if (S.bgSave) { try { S.bgSave(); } catch {} } // keep the play position
  location.reload();
  return true;
}
function showUpdateChip() {
  if ($("#updChip")) return;
  const b = document.createElement("button");
  b.type = "button"; b.id = "updChip"; b.className = "upd-chip"; b.dataset.act = "applyupdate";
  b.textContent = "Update ready. Tap to update.";
  document.body.appendChild(b);
  // Nothing in the way any more (the player closed, a video ended): update without waiting for a page change.
  setInterval(() => { if (document.visibilityState === "visible" && !updateBusy()) applyUpdate(false); }, 4000);
}
async function checkForUpdate() {
  if (updateReady) { applyUpdate(false); return; }
  if (Date.now() - lastUpdateCheck < 60000) return;
  lastUpdateCheck = Date.now();
  try {
    const t = await (await fetch("./index.html?u=" + Date.now(), { cache: "no-store" })).text();
    const m = /const BUILD = "([^"]+)"/.exec(t);
    if (m && m[1] !== BUILD) { updateReady = m[1]; applyUpdate(false); }
  } catch {}
}
setTimeout(checkForUpdate, 3000);
window.addEventListener("hashchange", () => { document.title = "Jarvis"; route(); if (updateReady) setTimeout(() => applyUpdate(false), 300); });

// ---------- install (PWA) ----------
const isStandalone = () => { try { return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches; } catch { return false; } };
function iosInstallHint() {
  const ua = navigator.userAgent;
  const ios = /iP(hone|od|ad)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  if (!ios || !safari || isStandalone() || LS.get("mcdtv_web_ios_hint")) return;
  LS.set("mcdtv_web_ios_hint", "1"); // shown once
  const d = document.createElement("div");
  d.className = "ioshint"; d.id = "iosHint"; d.setAttribute("role", "note");
  d.innerHTML = `<p>Tap Share, then Add to Home Screen to install Jarvis.</p><button type="button" data-act="dismisshint" aria-label="Dismiss">&#215;</button>`;
  document.body.appendChild(d);
  setTimeout(() => { if (d.isConnected) d.remove(); }, 20000);
}
if ("serviceWorker" in navigator && window.isSecureContext) {
  // The version in the worker's address: a new BUILD installs a new worker with its own shell cache, and the old
  // cache is deleted when it takes over. updateViaCache "none": the browser never uses a stale copy of sw.js.
  window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js?v=" + encodeURIComponent(BUILD), { updateViaCache: "none" }).catch((e) => logErr("Service worker: " + ((e && e.message) || e), "sw.js")); });
}

// ---------- start ----------
(async function start() {
  if (isInvite(location.hash)) {
    // Opened from an invite: set this browser up, keep the invite for the Home Screen app, show the next steps.
    const h = location.hash;
    if (await importAny(h)) { LS.set(INVITE_KEY, location.origin + location.pathname + h); LS.set(WELCOME_KEY, "1"); S.profile = LS.get(PROFILE_KEY) || S.profile; S.init = readJSON(INIT_KEY); S.plists = readJSON(PLISTS_KEY) || {}; }
    history.replaceState(null, "", location.pathname + location.search + "#/welcome");
  }
  updateProfileUI();
  const fromHash = parseLink(location.hash);
  const stored = parseLink(LS.get(LINK_KEY));
  if (fromHash) { history.replaceState(null, "", location.pathname + location.search + "#/"); await pair(fromHash); }
  else if (stored) await pair(stored);
  else setStatus("none");
  adoptHouse(); // the Control page may know the house when no TV sent it here
  if (!S.link) autoFindTvs();
  route();
  // The house's copy: settings and lists even when no TV answers.
  syncHouse();
  setTimeout(iosInstallHint, 2500);
})();
