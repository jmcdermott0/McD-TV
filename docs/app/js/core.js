"use strict";
// Jarvis web app, core.js. Core: errors, crypto, app state, profile photos, relay, the house and its TVs, TMDB, render helpers, router.
// One of the classic scripts that docs/app/index.html loads in order; they share one global scope, as when
// they were a single <script>. Top-level code here may only use what an earlier file or this file defines.
// const BUILD lives in index.html. Change it with: node tools/webtest/bump-build.mjs

// Jarvis web app. Talks to the TV through the same encrypted ntfy.sh relay as the
// Control page (docs/index.html): link "#<relayId>.<base64urlKey>", topics
// mcdtv-<id>-in / mcdtv-<id>-out, messages "v1:" + base64url(iv(12) || AES-256-GCM(deflate-raw(JSON))).
// The key never leaves this browser.
const RELAY = "https://ntfy.sh/";
const TMDB = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p/";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
/** Settings > Playback > Live TV guide: "1" turns the extra guide for free channels off on this device. */
const GX_OFF = "mcdtv_web_guide_extra_off";
const LS = {
  get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
function readJSON(k) { try { return JSON.parse(LS.get(k) || "null"); } catch { return null; } }

// ---------- recent errors (Settings > Recent errors) ----------
// Uncaught errors and unhandled promise rejections, newest first, at most 30, so silent failures are visible.
// Never stores secrets: query strings and fragments are cut from links, and long key-like strings are hidden.
const ERR_KEY = "mcdtv_web_errors", ERR_MAX = 30;
const scrubErr = (s) => String(s == null ? "" : s)
  .replace(/\b((?:https?|wss?|blob):\/\/[^\s?#"'<>)]*)[?#][^\s"'<>)]*/gi, "$1")
  .replace(/#[A-Za-z0-9_.-]{16,}/g, "#[hidden]")
  .replace(/[A-Za-z0-9_+/=-]{32,}/g, "[hidden]")
  .slice(0, 300);
function errList() { const a = readJSON(ERR_KEY); return Array.isArray(a) ? a : []; }
function logErr(msg, where) {
  try {
    const m = scrubErr(msg) || "Unknown error", w = scrubErr(where);
    const a = errList(), top = a[0];
    if (top && top.m === m && top.w === w) { top.n = (top.n || 1) + 1; top.t = Date.now(); }
    else a.unshift({ t: Date.now(), m, w, h: scrubErr(String(location.hash).split("?")[0]).slice(0, 40) });
    LS.set(ERR_KEY, JSON.stringify(a.slice(0, ERR_MAX)));
    const ul = document.getElementById("errList"); if (ul && typeof drawErrs === "function") drawErrs();
  } catch {}
}
window.addEventListener("error", (e) => {
  if (!e || (!e.message && !e.error)) return; // a failed image or script load: not a code error
  logErr(e.message || (e.error && e.error.message) || "Error", (e.filename ? e.filename.split("/").pop() : "") + (e.lineno ? ":" + e.lineno : ""));
});
window.addEventListener("unhandledrejection", (e) => {
  const r = e && e.reason;
  if (r && r.harmless) return; // TMDB has no such title: nothing broke
  logErr("Unhandled: " + (r && r.message ? (r.name && r.name !== "Error" ? r.name + ": " : "") + r.message : String(r)), "");
});
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LINK_KEY = "mcdtv_link"; // shared with the Control page (same origin)
const INIT_KEY = "mcdtv_web_init";
const RD_KEY = "mcdtv_web_rd"; // old: a copy of the TV's Real-Debrid token. No longer used: removed at start.
const POS_KEY = "mcdtv_web_pos"; // Play here resume positions
const PROFILE_KEY = "mcdtv_web_profile"; // the profile watching on this device: "p1", "p2" or "p3"
const PLISTS_KEY = "mcdtv_web_plists"; // each profile's lists from the TV: {p1: {watchlist, favorites, continue, live_favorites, ts}, ...}
const JKEY = "mcdtv_web_jarvis"; // Ask Jarvis key from the TV, saved on this device (only while "Use Jarvis on this device" is on)
const JLOCAL = "mcdtv_web_jarvis_local"; // "0" = off; anything else = on (the default)
const PIDS = ["p1", "p2", "p3"];
const KIDS_PID = "p3";
const DEFAULT_PROFILES = [{ id: "p1", name: "Dad" }, { id: "p2", name: "Mom" }, { id: "p3", name: "Kids" }];

// ---------- pairing link ----------
function parseLink(h) {
  const m = /#?([a-z0-9]{10,40})\.([A-Za-z0-9_-]{40,50})$/.exec(String(h || "").trim());
  return m ? { id: m[1], key: m[2] } : null;
}

// ---------- crypto: deflate-raw + AES-256-GCM, "v1:" + base64url(iv || ciphertext+tag) ----------
const b64u = {
  enc(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)),
};
/** SHA-256 of a text, as bytes. */
const sha = async (t) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
async function importKey(k64) { return crypto.subtle.importKey("raw", b64u.dec(k64), "AES-GCM", false, ["encrypt", "decrypt"]); }
async function encrypt(obj, key) {
  const zipped = await pipe(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream("deflate-raw"));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, zipped));
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
  return "v1:" + b64u.enc(all);
}
async function decrypt(msg, key) {
  if (!msg || !msg.startsWith("v1:")) return null;
  try {
    const all = b64u.dec(msg.slice(3));
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, key, all.slice(12)));
    return JSON.parse(new TextDecoder().decode(await pipe(pt, new DecompressionStream("deflate-raw"))));
  } catch { return null; }
}

// ---------- app state ----------
const S = {
  link: null, key: null, es: null,
  init: readJSON(INIT_KEY), // last "web_init" reply from the TV: keys, filters, list ids
  manualTmdb: LS.get("mcdtv_web_tmdb"),
  manualMdb: LS.get("mcdtv_web_mdb"),
  originPref: LS.get("mcdtv_web_origin"), // "" = same as the TV
  status: "none", initTimer: 0,
  addonParts: null, listParts: {}, streamCache: new Map(), playing: null, cleanup: null,
  profile: PIDS.includes(LS.get(PROFILE_KEY)) ? LS.get(PROFILE_KEY) : "",
  plists: readJSON(PLISTS_KEY) || {},
};
// Lists used to be stored with the rest of web_init (one profile only): they now come per profile.
if (S.init) { delete S.init.watchlist; delete S.init.favorites; delete S.init.continue; delete S.init.live_favorites; delete S.init.jarvis_key; }
const resWait = new Map(); // "rd_resolve" req id -> reply handler
LS.del(RD_KEY);
const pending = new Map(); // req id -> timeout
const askWait = new Map(); // "ask" req id -> reply handler
function keys() {
  const i = S.init || {};
  return { tmdb: i.tmdb_key || S.manualTmdb || "", mdb: i.mdblist_key || S.manualMdb || "", fromTv: !!i.tmdb_key };
}
function origin() {
  const o = String(S.originPref || (S.init && S.init.origin_filter) || "no_asia").toLowerCase();
  return o === "all" || o === "us" ? o : "no_asia";
}
const usOnly = () => !S.init || S.init.us_only !== false;
function lists() {
  const i = S.plists[S.profile || "p1"] || {};
  return { watchlist: i.watchlist || [], favorites: i.favorites || [], cont: CW.filter(RC.mergeCont(i.continue || [])), live: i.live_favorites || [] };
}
// Titles taken out of Continue Watching on this device, per profile: {"movie:11": "how far it was"}. Watching one again,
// here or on a TV, moves how far it is and brings it back. The saved spot itself is not touched.
const CW = {
  key: () => "mcdtv_web_cont_hide@" + (S.profile || "p1"),
  sig: (r) => [r.season || 0, r.episode || 0, r.progress || 0].join("."),
  all() { const o = readJSON(CW.key()); return o && typeof o === "object" ? o : {}; },
  filter(refs) { const h = CW.all(); return refs.filter((r) => h[r.type + ":" + r.id] !== CW.sig(r)); },
  hide(type, id) {
    const r = lists().cont.find((x) => x.type === type && +x.id === +id); if (!r) return;
    LS.set(CW.key(), JSON.stringify(Object.fromEntries([...Object.entries(CW.all()).slice(-60), [type + ":" + id, CW.sig(r)]])));
  },
  show(type, id) { const h = CW.all(); delete h[type + ":" + id]; LS.set(CW.key(), JSON.stringify(h)); },
};
function savePlists() { LS.set(PLISTS_KEY, JSON.stringify(S.plists)); }
// Another tab of this app changed the lists: use them here, so the next change made here keeps them.
window.addEventListener("storage", (e) => { if (e.key === PLISTS_KEY && e.newValue) { S.plists = readJSON(PLISTS_KEY) || S.plists; onListsChanged(); } });
function profiles() {
  const p = S.init && Array.isArray(S.init.profiles) ? S.init.profiles : [];
  return DEFAULT_PROFILES.map((d) => { const x = p.find((o) => o && o.id === d.id); return { id: d.id, name: String((x && x.name) || d.name).slice(0, 20) }; });
}
const profileName = (id) => (profiles().find((p) => p.id === id) || { name: "Profile" }).name;
const isKids = () => S.profile === KIDS_PID;
const initial = (n) => (String(n || "?").trim()[0] || "?").toUpperCase();
function updateProfileUI() {
  const pill = $("#profpill"); if (!pill) return;
  pill.classList.toggle("hidden", !S.profile);
  if (!S.profile) return;
  const n = profileName(S.profile);
  $("#proflbl").textContent = n;
  const av = $("#profav"), u = PH.url(S.profile);
  av.textContent = u ? "" : initial(n); av.classList.toggle("kids", isKids());
  av.classList.toggle("photo", !!u); av.style.backgroundImage = u ? "url(" + u + ")" : "";
  pill.setAttribute("aria-label", "Profile: " + n + ". Switch profile");
}
function setProfile(id) {
  if (!PIDS.includes(id)) return;
  const changed = S.profile !== id, wasKids = isKids();
  S.profile = id; LS.set(PROFILE_KEY, id);
  updateProfileUI();
  if (wasKids !== isKids()) LV.reset(); // Kids has its own channel list
  if (changed) { tcache.clear(); if (S.link) askInit(); }
}
/** A profile's circle: its photo when it has one, else its first letter. */
function pavHTML(p) {
  const u = PH.url(p.id);
  return `<span class="pav${p.id === KIDS_PID ? " kids" : ""}${u ? " photo" : ""}"${u ? ` style="background-image:url(${u})"` : ""}>${u ? "" : esc(initial(p.name))}</span>`;
}

// ---------- profile photos ----------
// One photo per profile (Settings > Profile > Profile photos): a 192 px square JPEG made here from a photo picked
// on this device. It is kept on this device (PHOTO_KEY) and sent to the linked TV in pieces, encrypted, over the
// relay; the TV shares it with the house's other TVs. It is never uploaded anywhere else. Same piece size and
// version as the TV (app/src/main/java/com/mcd/tv/data/PhotoCodec.kt). web_init says which version each TV has.
const PHOTO_KEY = "mcdtv_web_photos";
const PH = (() => {
  // MAX keeps a photo to 7 pieces. Each piece is about one message on the house topic and a TV sends at most 25
  // at once (then one per 20 min), so all three photos reach the other TVs within that burst. A 30 KB limit made
  // 14 to 17 pieces per photo, and TVs that were off missed them for days. TVs still accept bigger ones (TV_MAX).
  const SIDE = 192, CHUNK = 1600, MAX = 10000, TV_MAX = 32000;
  const HOLD = 120000; // after a change here, the TV's older answer is ignored this long (it may not have the photo yet)
  const asked = {}, resent = {}, parts = {};
  const all = () => { const o = readJSON(PHOTO_KEY); return o && typeof o === "object" ? o : {}; };
  function save(o) { try { localStorage.setItem(PHOTO_KEY, JSON.stringify(o)); return true; } catch { return false; } }
  const valid = (d) => typeof d === "string" && d.length >= 8 && d.length <= TV_MAX && d.length % 4 === 0 && d.startsWith("/9j/") && /^[A-Za-z0-9+/]+={0,2}$/.test(d);
  async function version(d) { return [...(await sha(d)).slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
  function get(pid) { const r = all()[pid]; return r && valid(r.d) ? r : null; }
  const url = (pid) => { const r = get(pid); return r ? "data:image/jpeg;base64," + r.d : ""; };
  const split = (d) => d.match(new RegExp(".{1," + CHUNK + "}", "g")) || [];

  async function load(file) {
    try { return await createImageBitmap(file); } catch {}
    return new Promise((ok, no) => {
      const u = URL.createObjectURL(file), i = new Image();
      i.onload = () => { URL.revokeObjectURL(u); ok(i); };
      i.onerror = () => { URL.revokeObjectURL(u); no(new Error("unreadable")); };
      i.src = u;
    });
  }
  /** A picked file as a small square JPEG (base64). A tall photo is cut a little above the middle, where faces are. */
  async function shrink(file) {
    const src = await load(file);
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
    if (!w || !h) throw new Error("unreadable");
    const side = Math.min(w, h), c = document.createElement("canvas");
    c.width = c.height = SIDE;
    const g = c.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, SIDE, SIDE);
    g.imageSmoothingQuality = "high";
    g.drawImage(src, (w - side) / 2, (h - side) * (h > w ? 0.3 : 0.5), side, side, 0, 0, SIDE, SIDE);
    if (src.close) src.close();
    for (const q of [0.85, 0.75, 0.62, 0.5, 0.4, 0.32, 0.25]) {
      const d = c.toDataURL("image/jpeg", q).split(",")[1] || "";
      if (valid(d) && d.length <= MAX) return d;
    }
    throw new Error("too big");
  }
  /** Sends [pid]'s photo (or its removal, d "") to the linked TV. The TV answers once it has every piece. */
  async function send(pid, v, d) {
    if (!S.link) return false;
    const req = newReq(), target = linkedTv(), base = { cmd: "profile_photo", req, profile: pid, v };
    if (target && target.dev) base.to = target.dev;
    const pieces = d ? split(d) : [""];
    pending.set(req, setTimeout(() => { pending.delete(req); toast((linkedTvName() || "Your TV") + " is not answering. The photo is saved here and goes to the TV when Jarvis is on.", "warn"); }, 20000));
    try {
      for (let i = 0; i < pieces.length; i++) await relaySend(d ? { ...base, ts: Date.now(), part: i, parts: pieces.length, data: pieces[i] } : { ...base, ts: Date.now() });
      return true;
    } catch { clearTimeout(pending.get(req)); pending.delete(req); toast("Couldn't reach the relay. The photo is saved here.", "warn"); return false; }
  }
  async function set(pid, file) {
    const d = await shrink(file), v = await version(d), o = all();
    o[pid] = { v, d, at: Date.now() };
    if (!save(o)) throw new Error("storage");
    await send(pid, v, d);
    return v;
  }
  async function remove(pid) {
    const o = all(); o[pid] = { v: "", at: Date.now() }; save(o);
    await send(pid, "", "");
  }
  function redraw() {
    updateProfileUI();
    const r = parseRoute().path;
    if (r[0] === "profiles" || (r[0] === "settings" && r[1] === "profile")) route();
  }
  /**
   * web_init's "photos" ({p1: version or ""}, newer TVs only). The TV holds the house's copy. [removed]: profiles
   * whose photo was removed on purpose (newer TVs). A TV that just has not got a photo yet gets this device's copy.
   */
  function onTv(photos, removed) {
    if (!photos || typeof photos !== "object" || !S.link) return;
    const o = all(), now = Date.now();
    let changed = false;
    for (const pid of PIDS) {
      if (typeof photos[pid] !== "string") continue;
      const tv = photos[pid], mine = o[pid] || { v: "" }, have = valid(mine.d) ? mine.v : "";
      if (tv === have) { if (o[pid] && !mine.ok) { mine.ok = true; changed = true; } continue; }
      if (now - (mine.at || 0) < HOLD) continue; // our own change may still be on its way
      // Changed here and never confirmed by a TV (the send failed, or the TV was off): ours is the newer one. Send it
      // again, at most every 5 minutes, and never take the TV's older photo over it.
      if (mine.at && !mine.ok && (have || mine.v === "")) {
        if (now - (resent[pid] || 0) > 300000) { resent[pid] = now; send(pid, have, have ? mine.d : ""); }
        continue;
      }
      if (!tv) {
        // The TV has none. Removed on purpose (a newer TV says so, or an older TV after this photo reached a TV):
        // drop ours. Else the TV never got it (it was off while the house shared it): send it.
        const gone = Array.isArray(removed) ? removed.includes(pid) : !!mine.ok;
        if (gone) { delete o[pid]; changed = true; }
        else if (have && !resent[pid]) { resent[pid] = 1; send(pid, have, mine.d); }
      } else if (now - (asked[pid + tv] || 0) > 300000) {
        asked[pid + tv] = now;
        const cmd = { cmd: "profile_photo_get", req: newReq(), ts: now, profile: pid };
        const target = linkedTv(); if (target && target.dev) cmd.to = target.dev;
        relaySend(cmd).catch(() => {});
      }
    }
    if (changed) { save(o); redraw(); }
  }
  /** A piece of a photo from the TV ({profile, v, part, parts, data}), the answer to "profile_photo_get". */
  async function onPiece(m) {
    const pid = m.profile, v = String(m.v || ""), n = +m.parts || 0, i = +m.part;
    if (!PIDS.includes(pid) || !/^[0-9a-f]{16}$/.test(v) || !(n >= 1 && n <= 20) || !(i >= 0 && i < n) || typeof m.data !== "string" || m.data.length > CHUNK) return;
    let P = parts[pid];
    if (!P || P.v !== v || P.n.length !== n) P = parts[pid] = { v, n: new Array(n).fill(null) };
    P.n[i] = m.data;
    if (!P.n.every((x) => x !== null)) return;
    delete parts[pid];
    const d = P.n.join(""), o = all(), mine = o[pid];
    if (!valid(d) || (await version(d)) !== v) return;
    if (mine && mine.v === v && valid(mine.d)) return;
    if (mine && Date.now() - (mine.at || 0) < HOLD) return; // changed here meanwhile: ours goes to the TV
    o[pid] = { v, d, at: 0, ok: true };
    if (save(o)) redraw();
  }
  return { url, get, set, remove, onTv, onPiece, version, shrink };
})();

// Ask Jarvis on this device (no TV needed): the key the TV shares, saved here while the setting is on.
const jarvisLocalOn = () => LS.get(JLOCAL) !== "0";
const jarvisKey = () => (jarvisLocalOn() ? LS.get(JKEY) : "");
const inWL = (type, id) => lists().watchlist.some((r) => r.type === type && +r.id === +id);
const contFor = (type, id) => lists().cont.find((r) => r.type === type && +r.id === +id);
function saveInit() { if (S.init) { LS.set(INIT_KEY, JSON.stringify(S.init)); if (typeof backupAddons === "function") backupAddons(); } }

// ---------- Jarvis relay address ----------
// The relay runs on Cloudflare Workers (cloudflare/relay in the repo).
const JARVIS_RELAY = "https://jarvis-relay.jmcdermott0.workers.dev";
// The first relay, still on Netlify. Second try for the IPTV channel list only. Keep it: some providers refuse
// Cloudflare's addresses and answer Netlify's (December 24, 2026: without it Live TV was empty).
const JARVIS_RELAY_FALLBACK = "https://jarvis-rd.netlify.app";
// The Wall (photo frame and family calendar), cloudflare/wall. Its keys are made from the house key, the same way
// the TV makes them (app/.../data/WallAuth.kt), so nobody keeps a Wall key or upload code.
const JARVIS_WALL = "https://jarvis-wall.jmcdermott0.workers.dev";
async function wallKey(label) {
  const h = S.init && S.init.house ? String(S.init.house).split(".")[1] || "" : "";
  let raw; try { raw = b64u.dec(h); } catch { return ""; }
  if (!h || raw.length < 16) return "";
  const k = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u.enc(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("jarvis-wall|" + label)))).slice(0, 32);
}

// ---------- resume sync (cloud) ----------
// Where each profile left off, shared with the house's TVs through the Jarvis relay (cloudflare/relay,
// /resume), so the TV and the phone pick up where the other stopped, even when the TV is off. Encrypted here
// with a key from the house key (the TV sends it with its settings); the relay sees only tags and ciphertext.
// Same format as the TV (app/src/main/java/com/mcd/tv/data/ResumeCloud.kt).
const RC = (() => {
  const URL_R = JARVIS_RELAY + "/resume";
  const URL_H = JARVIS_RELAY + "/house";
  const last = {}; // profile -> newest first [{type, id, name, poster, backdrop, season, episode, pos, dur, at}]
  const inflight = {};
  let K = null, kFor = "";
  const enc64 = b64u.enc, unb64u = (s) => b64u.dec(String(s)); // the shared base64url helpers
  const houseKey = () => { const h = S.init && S.init.house; return h ? String(h).split(".")[1] || "" : ""; };
  async function keys() {
    const hk = houseKey();
    if (!hk || !(window.crypto && crypto.subtle)) return null;
    if (K && kFor === hk) return K;
    const mac = await crypto.subtle.importKey("raw", unb64u(hk), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sign = async (label) => new Uint8Array(await crypto.subtle.sign("HMAC", mac, new TextEncoder().encode("jarvis-resume|" + label)));
    const aes = await crypto.subtle.importKey("raw", await sign("enc"), "AES-GCM", false, ["encrypt", "decrypt"]);
    const tag = async (label) => enc64(await sign(label)).slice(0, 22);
    K = { tag, aes, house: await tag("house") }; kFor = hk;
    return K;
  }
  const pid = () => S.profile || "p1";
  async function list(profile = pid(), force = false) {
    const k = await keys(); if (!k) return [];
    const c = inflight[profile];
    if (c && !force && Date.now() - c.at < 20000) return c.p;
    const p = (async () => {
      try {
        const r = await fetch(`${URL_R}?h=${k.house}&p=${await k.tag("profile|" + profile)}`, { cache: "no-store" });
        if (!r.ok) return last[profile] || [];
        const j = await r.json(), out = [];
        for (const rec of Object.values(j.e || {})) {
          try {
            const all = unb64u(rec.v);
            const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, k.aes, all.slice(12));
            const o = JSON.parse(new TextDecoder().decode(pt));
            let pos = +o.pos || 0, at = +o.at || 0;
            if (rec.pp != null && +rec.pt > at) { pos = +rec.pp * 1000; at = +rec.pt; } // a player app reported it
            if (o.type && o.id) out.push({ ...o, id: +o.id, season: +o.season || 0, episode: +o.episode || 0, pos, dur: +o.dur || 0, at });
          } catch {}
        }
        out.sort((a, b) => b.at - a.at);
        last[profile] = out;
        return out;
      } catch { return last[profile] || []; }
    })();
    inflight[profile] = { at: Date.now(), p };
    return p;
  }
  /** Saves one position. opts.nh: hash of a one-time code a player app can use to report where it stopped. */
  async function push(m, pos, dur, opts = {}) {
    const k = await keys(); if (!k || !m || !m.type || !m.id) return null;
    const profile = pid(), at = Date.now();
    const o = { type: m.type, id: +m.id, name: m.name || "", poster: m.poster || "", backdrop: m.backdrop || "",
      season: +m.season || 0, episode: +m.episode || 0, pos: Math.max(0, Math.round(pos)), dur: Math.max(0, Math.round(dur || 0)), at };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.aes, new TextEncoder().encode(JSON.stringify(o))));
    const v = new Uint8Array(12 + ct.length); v.set(iv); v.set(ct, 12);
    const tk = await k.tag("title|" + m.type + ":" + m.id), ptag = await k.tag("profile|" + profile);
    // Update the local copy right away (Continue Watching, the next resume).
    const L = (last[profile] || []).filter((x) => !(x.type === o.type && +x.id === o.id));
    last[profile] = [o, ...L];
    try {
      await fetch(`${URL_R}?h=${k.house}&p=${ptag}`, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ k: tk, t: at, v: enc64(v), ...(opts.nh ? { nh: opts.nh } : {}) }), keepalive: true });
    } catch {}
    return { house: k.house, ptag, tk };
  }
  const peekFor = (type, id, profile = pid()) => (last[profile] || []).find((x) => x.type === type && +x.id === +id) || null;
  /** Continue Watching: titles from the cloud (newest first), then the TV's list for the rest. */
  function mergeCont(snap) {
    const cl = last[pid()] || [];
    if (!cl.length) return snap;
    const seen = new Set(), out = [];
    for (const r of cl) {
      seen.add(r.type + ":" + r.id);
      const prog = r.dur > 0 ? r.pos / r.dur : 0;
      if (r.pos > 60000 && prog < 0.92) { out.push({ type: r.type, id: r.id, season: r.season, episode: r.episode, progress: Math.round(prog * 100) / 100, at: r.at }); continue; }
      // Shows, like the TV (ContinueRules.kt): a finished episode puts the next one up, and a later episode
      // that was only just started still counts. Shows with nothing in progress leave after 60 days.
      if (r.type !== "tv" || !(r.season > 0) || !(r.episode > 0) || Date.now() - (r.at || 0) > 60 * 86400000) continue;
      if (prog >= 0.92) out.push({ type: r.type, id: r.id, season: r.season, episode: r.episode + 1, progress: 0, next: true, at: r.at });
      else if (r.season > 1 || r.episode > 1) out.push({ type: r.type, id: r.id, season: r.season, episode: r.episode, progress: Math.round(prog * 100) / 100, at: r.at });
    }
    for (const x of snap) if (!seen.has(x.type + ":" + x.id)) out.push(x);
    return out;
  }
  let sig = "";
  /** Fetch, and redraw the list rows when something changed. */
  function refresh() {
    list(pid()).then((l) => {
      const s2 = l.map((x) => x.type + x.id + ":" + x.at).join(",");
      if (s2 !== sig) { const first = !sig && !l.length; sig = s2; if (!first) onListsChanged(); }
    }).catch(() => {});
  }
  // Live TV favorites (stream numbers) per profile, kept beside the positions so a phone has them even when
  // every TV is off. Same format on the TV (ResumeCloud.pushLiveFavs): profile tag "livefav|pN", key "list".
  /** {ids, at}, or null when it can't be read. Nobody saved a list yet: {ids: [], at: 0}. Never write after a null. */
  async function favGet(profile = pid()) {
    const k = await keys(); if (!k) return null;
    try {
      const r = await fetch(`${URL_R}?h=${k.house}&p=${await k.tag("livefav|" + profile)}`, { cache: "no-store" });
      if (!r.ok) return null;
      const rec = ((await r.json()).e || {})[await k.tag("list")]; if (!rec) return { ids: [], at: 0 };
      const all = unb64u(rec.v);
      const o = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, k.aes, all.slice(12))));
      return Array.isArray(o.ids) ? { ids: o.ids.map(String).filter((x) => /^\d+$/.test(x)), at: +rec.t || +o.at || 0 } : null;
    } catch { return null; }
  }
  /** True when the relay took it. */
  async function favPut(ids, profile = pid()) {
    const k = await keys(); if (!k) return false;
    const at = Date.now(), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.aes, new TextEncoder().encode(JSON.stringify({ ids: ids.slice(0, 300), at }))));
    const v = new Uint8Array(12 + ct.length); v.set(iv); v.set(ct, 12);
    try {
      const r = await fetch(`${URL_R}?h=${k.house}&p=${await k.tag("livefav|" + profile)}`, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ k: await k.tag("list"), t: at, v: enc64(v) }), keepalive: true });
      return r.ok;
    } catch { return false; }
  }
  // Files flagged as incomplete (SH), for the whole house: profile tag "badsrc", key tag "title|<titleKey>",
  // value {f:[{k,s,at}],at}. Same entries as the TV (BadSources.kt).
  async function badGet(titleKey) {
    const k = await keys(); if (!k) return [];
    try {
      const r = await fetch(`${URL_R}?h=${k.house}&p=${await k.tag("badsrc")}`, { cache: "no-store" });
      if (!r.ok) return [];
      const rec = ((await r.json()).e || {})[await k.tag("title|" + titleKey)]; if (!rec) return [];
      const all = unb64u(rec.v);
      return SH.decode(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, k.aes, all.slice(12))));
    } catch { return []; }
  }
  async function badPut(titleKey, flags) {
    const k = await keys(); if (!k) return;
    const at = Date.now(), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.aes, new TextEncoder().encode(SH.encode(flags, at))));
    const v = new Uint8Array(12 + ct.length); v.set(iv); v.set(ct, 12);
    try {
      await fetch(`${URL_R}?h=${k.house}&p=${await k.tag("badsrc")}`, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ k: await k.tag("title|" + titleKey), t: at, v: enc64(v) }), keepalive: true });
    } catch {}
  }
  /** The house's setup snapshot (settings and every profile's lists), kept current by every TV (HouseCloud.kt). */
  async function houseGet() {
    const k = await keys(); if (!k) return null;
    try {
      const r = await fetch(`${URL_H}?h=${k.house}&k=${await k.tag("setup")}`, { cache: "no-store" });
      if (!r.ok) return null;
      const j = await r.json(), all = unb64u(j.v);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12) }, k.aes, all.slice(12))));
    } catch { return null; }
  }
  return { list, push, peekFor, mergeCont, refresh, favGet, favPut, badGet, badPut, houseGet, ready: () => !!houseKey() };
})();

/**
 * Sources that stop far short of the title (a cut-off file, or one that dies at one spot). Same rules as the
 * TV (app/.../data/SourceHealth.kt); tools/webtest/qa.mjs checks both give the same answers. Where you are
 * belongs to the title; a flag belongs to one file. Any device resumes at the position with any source and
 * lists flagged files last.
 */
const SH = (() => {
  const RATIO = 0.7, SHORT = 5 * 60000, MAX = 8, KEEP = 90 * 86400000, LKEY = "mcdtv_badsrc";
  const H40 = /^[a-f0-9]{40}$/;
  const after = (s, d) => { const i = s.indexOf(d); return i < 0 ? "" : s.slice(i + d.length); };
  const before = (s, d) => { const i = s.indexOf(d); return i < 0 ? s : s.slice(0, i); };
  /** A 40-character torrent hash in the path of a link, lower case. */
  function hashInLink(url) {
    const path = before(before(after(after(String(url || ""), "://"), "/"), "?"), "#");
    const seg = path.split("/").find((x) => H40.test(x.toLowerCase()));
    return seg ? seg.toLowerCase() : null;
  }
  async function sha16(t) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
  }
  /** The same key on every device for one file. A plain link is hashed, so a login in it is never stored. */
  async function key(s) {
    const ih = String(s.infoHash || "").toLowerCase();
    const h = H40.test(ih) ? ih : s.url ? hashInLink(s.url) : null;
    if (h) return "h:" + h;
    if (s.url && String(s.url).trim()) return "u:" + await sha16(String(s.url));
    return "n:" + await sha16(`${s.addon || ""}|${s.name || ""}|${s.title || ""}`);
  }
  const titleKey = (type, id, season, episode) => (type === "tv" && +season > 0 ? `tv:${+id}:${+season}:${+episode}` : `${type}:${+id}`);
  const expected = (srcDur, runtime, savedDur) => Math.max(+srcDur || 0, +runtime || 0, +savedDur || 0, 0);
  const incomplete = (at, exp) => exp > 0 && Math.max(0, at) < exp * RATIO && exp - Math.max(0, at) >= SHORT;
  const shortSource = (srcDur, exp) => srcDur > 0 && incomplete(srcDur, exp);
  /** The length saved with a position: the title's when this source is cut off (else a stop reads as "watched"). */
  function progressDur(srcDur, runtime, savedDur) {
    const exp = expected(0, runtime, savedDur);
    return srcDur > 0 && !shortSource(srcDur, exp) ? srcDur : exp > 0 ? exp : srcDur;
  }
  /** One flag per file: the newest report's spot and time, the higher score n (times reported; never drops). */
  function merge(a, b, now) {
    const best = new Map();
    for (const f of [...(a || []), ...(b || [])]) {
      if (!f || !f.k || now - (+f.at || 0) >= KEEP) continue;
      const o = best.get(f.k), n = Math.max(1, +f.n || 1, o ? o.n : 0);
      if (!o || +f.at > +o.at) best.set(f.k, { k: f.k, s: +f.s || 0, at: +f.at || 0, n }); else o.n = n;
    }
    return [...best.values()].sort((x, y) => y.at - x.at).slice(0, MAX);
  }
  /** A new report of [k] here: one more than the score the house already has. */
  const report = (existing, k, s, now) => merge([{ k, s: Math.round(s), at: now, n: (((existing || []).find((f) => f.k === k) || {}).n || 0) + 1 }], existing, now);
  const encode = (flags, now) => JSON.stringify({ f: (flags || []).map((f) => ({ k: f.k, s: f.s, at: f.at, n: f.n || 1 })), at: now });
  function decode(text) {
    try { const o = JSON.parse(text); return Array.isArray(o.f) ? o.f.filter((f) => f && typeof f.k === "string" && f.k && f.k.length <= 80).map((f) => ({ k: f.k, s: +f.s || 0, at: +f.at || 0, n: Math.max(1, +f.n || 1) })) : []; } catch { return []; }
  }
  /** [list] with flagged files moved to the end, lowest score first. [flagged]: a Map of key to score (or a Set). */
  function demote(list, flagged, keyOf) {
    if (!flagged || !flagged.size) return list;
    const sc = (x) => (flagged instanceof Map ? flagged.get(keyOf(x)) : flagged.has(keyOf(x)) ? 1 : undefined);
    return list.filter((x) => sc(x) === undefined).concat(list.filter((x) => sc(x) !== undefined).sort((a, b) => sc(a) - sc(b)));
  }
  const local = () => readJSON(LKEY) || {};
  const flags = (tk) => local()[tk] || [];
  function saveLocal(tk, list) {
    const all = local(); all[tk] = list;
    const ks = Object.keys(all);
    if (ks.length > 200) ks.sort((a, b) => Math.max(0, ...all[a].map((f) => f.at)) - Math.max(0, ...all[b].map((f) => f.at))).slice(0, ks.length - 200).forEach((k) => delete all[k]);
    LS.set(LKEY, JSON.stringify(all));
  }
  /** Flagged files of this title with their score: a Map of key to times reported (has / get / size). */
  const flagged = (tk) => new Map(flags(tk).map((f) => [f.k, f.n || 1]));
  /** Merges the house's flags for this title into this device's (one request). Returns [flagged]. */
  async function refresh(tk) {
    const shared = await RC.badGet(tk);
    if (shared.length) saveLocal(tk, merge(flags(tk), shared, Date.now()));
    return flagged(tk);
  }
  /** This file stopped for good at [stoppedMs]: flag it here, then add one to the house's score. */
  async function mark(tk, k, stoppedMs) {
    const now = Date.now(), before = flags(tk);
    saveLocal(tk, report(before, k, stoppedMs, now));
    try {
      const out = report(merge(before, await RC.badGet(tk), now), k, stoppedMs, now);
      await RC.badPut(tk, out);
      saveLocal(tk, merge(flags(tk), out, Date.now()));
    } catch {}
  }
  return { key, hashInLink, titleKey, expected, incomplete, shortSource, progressDur, merge, report, encode, decode, demote, flagged, refresh, mark, RATIO, SHORT };
})();

/**
 * Where to start [m]: the newest of this browser's saved spot and the house's (cloud) for this exact
 * episode, else the TV's Continue Watching. Milliseconds; 0 = from the start (or finished).
 */
function resumeAt(m, durMs) {
  const saved = getPos(m);
  const cl = RC.peekFor(m.type, m.id);
  const cands = [];
  if (saved) cands.push({ p: saved.p, at: saved.at || 0 });
  if (cl && (m.type !== "tv" || (cl.season === +m.season && cl.episode === +m.episode))) cands.push({ p: cl.pos, at: cl.at });
  cands.sort((a, b) => b.at - a.at);
  const dur = durMs || (cl && cl.dur) || (saved && saved.d) || 0;
  const top = cands[0];
  if (top) return top.p > 30000 && (!dur || top.p < dur * 0.92) ? top.p : 0;
  const c = lists().cont.find((r) => r.type === m.type && +r.id === +m.id);
  if (c && dur && (m.type !== "tv" || (c.season === +m.season && c.episode === +m.episode)) && c.progress > 0.02 && c.progress < 0.92) return c.progress * dur;
  return 0;
}

/**
 * Infuse link that starts at [startMs] and, when Infuse closes, opens Jarvis's resume page with where it
 * stopped (Infuse x-callback-url "position"; the page saves it for the house). Plain link if that can't be set up.
 */
async function infuseLink(m, direct, startMs, durMs) {
  let link = extUrl("infuse", direct);
  if (startMs > 30000) link += "&position=" + Math.floor(startMs / 1000);
  try {
    if (!RC.ready()) return link;
    const n = b64u.enc(crypto.getRandomValues(new Uint8Array(18)));
    const nh = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(n)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const r = await RC.push(m, startMs, durMs, { nh });
    if (!r) return link;
    const page = location.origin + location.pathname.replace(/[^/]*$/, "") + "resume.html";
    link += "&x-success=" + encodeURIComponent(`${page}?h=${r.house}&p=${r.ptag}&k=${r.tk}&n=${n}&d=${Math.round((durMs || 0) / 1000)}`);
  } catch {}
  return link;
}

// ---------- hand-off to a player app (VLC): where you stopped ----------
// VLC can't report back, so Jarvis remembers when it handed a title over; when you come back it estimates
// where you stopped (start + time away, at most the length) and asks before saving it.
const HANDOFF_KEY = "mcdtv_web_handoff";
function noteHandoff(m, startMs, durMs) {
  LS.set(HANDOFF_KEY, JSON.stringify({ m: { type: m.type, id: m.id, name: m.name, poster: m.poster, backdrop: m.backdrop, season: m.season, episode: m.episode, label: m.label || m.name },
    start: Math.round(startMs || 0), dur: Math.round(durMs || 0), t0: Date.now(), profile: S.profile || "p1" }));
}
function askHandoff() {
  const h = readJSON(HANDOFF_KEY);
  if (!h || !h.m || $("#hoAsk")) return;
  const away = Date.now() - (+h.t0 || 0);
  if (away < 3 * 60000) return; // back within 3 minutes: nothing to save yet (ask on a later return)
  if (away > 8 * 3600000 || (h.profile || "p1") !== (S.profile || "p1")) { LS.del(HANDOFF_KEY); return; }
  const dur = +h.dur || 0;
  let est = (+h.start || 0) + away;
  if (dur) est = Math.min(est, dur);
  const box = document.createElement("div");
  box.id = "hoAsk"; box.className = "ho-ask"; box.setAttribute("role", "dialog");
  const draw = () => {
    box.innerHTML = `<b>Where did you stop in ${esc(h.m.label || h.m.name || "this")}?</b>
      <p class="muted">About <b style="color:var(--white)">${fmtTime(est / 1000)}</b>${dur ? " of " + fmtTime(dur / 1000) : ""}, from how long you were away. Adjust if needed.</p>
      <div class="rowf" style="gap:8px;flex-wrap:wrap">
        <button class="btn small" type="button" data-ho="-600">-10 min</button><button class="btn small" type="button" data-ho="-60">-1 min</button>
        <button class="btn small" type="button" data-ho="60">+1 min</button><button class="btn small" type="button" data-ho="600">+10 min</button></div>
      <div class="rowf" style="gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn small primary" type="button" data-ho="save">Save my spot</button>
        ${dur ? `<button class="btn small" type="button" data-ho="done">I finished it</button>` : ""}
        <button class="btn small" type="button" data-ho="skip">Didn't watch</button></div>`;
  };
  draw();
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ho]"); if (!b) return;
    const a = b.dataset.ho;
    if (a === "save" || a === "done") {
      const p = a === "done" ? dur : est;
      setPos(h.m, p, dur || p);
      RC.push(h.m, p, dur || p);
      if (S.link && S.key) relaySend({ cmd: "progress", type: h.m.type, id: h.m.id, season: h.m.season, episode: h.m.episode, position_ms: Math.round(p), duration_ms: Math.round(dur || p),
        name: h.m.name, poster: h.m.poster || "", backdrop: h.m.backdrop || "", ts: Date.now(), profile: h.profile || "p1" }).catch(() => {});
      toast(a === "done" ? "Marked as watched" : "Saved. Any TV picks up at " + fmtTime(p / 1000), "ok");
    }
    if (a === "save" || a === "done" || a === "skip") { LS.del(HANDOFF_KEY); box.remove(); onListsChanged(); return; }
    est = Math.max(0, Math.min(dur || Infinity, est + (+a) * 1000)); draw();
  });
  document.body.appendChild(box);
}
let hiddenAt = 0;
// Leaving the app (Home, app switcher, lock): save the play position now. iOS often skips pagehide and may
// freeze the page without warning, so hidden, pagehide and freeze all call this. The player sets S.bgSave.
function onBackground() { if (S.bgSave) { try { S.bgSave(); } catch {} } }
window.addEventListener("pagehide", onBackground);
document.addEventListener("freeze", onBackground);
// The one visibilitychange listener.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { hiddenAt = Date.now(); onBackground(); return; }
  setTimeout(askHandoff, 600); RC.refresh(); syncHouse();
  // iOS freezes a Home Screen app in the background and its live connection to the relay dies quietly:
  // reconnect after 30 s away (or a closed stream), else just ask the TV again.
  if (S.link) { if (!S.es || S.es.readyState === 2 || Date.now() - hiddenAt > 30000) connect(); else askInit(); }
  checkForUpdate();
});
window.addEventListener("pageshow", () => setTimeout(askHandoff, 800));

// ---------- relay ----------
function setStatus(s) {
  const was = S.status;
  S.status = s;
  if (s === "online" && was !== "online") setTimeout(() => WLQ.flush(), 1500); // the TV is back: resend watchlist edits it missed
  if (s === "offline" && was !== "offline") autoFindTvs(); // the linked TV is quiet: ask the house which TVs are on
  const dot = $("#tvdot"), lbl = $("#tvlbl");
  dot.className = "dot " + s;
  const nm = linkedTvName();
  lbl.textContent = nm ? nm + ({ connecting: " · connecting", offline: " · off" }[s] || "") : ({ none: "Not linked", connecting: "Connecting", online: "TV online", offline: "TV offline" }[s] || s);
  if (s === "online") { const b = $("#lvStale"); if (b) b.remove(); }
  const st = $("#setStatus"); if (st) st.innerHTML = statusHTML();
  // "Getting set up with your TV" spinner: swap it for the offline help once the TV fails to answer.
  if (s === "offline" && !keys().tmdb && $("#view .spinner")) route();
}
async function relaySend(cmd) {
  // keepalive: a progress save sent as the app goes to the background still gets out.
  const r = await fetch(RELAY + "mcdtv-" + S.link.id + "-in", { method: "POST", body: await encrypt(cmd, S.key), keepalive: true });
  if (!r.ok) throw new Error("Relay error " + r.status);
}
const newReq = () => Math.random().toString(36).slice(2, 10);
/**
 * Is the TV there right now? Anything heard live from it in the last 20 s counts. Else one "hello" (the TV
 * answers with its state) and up to [ms] for any reply. Callers fail fast on false instead of waiting 45 s.
 */
let aliveCheck = null;
function tvAlive(ms) {
  if (!S.link || !S.key) return Promise.resolve(false);
  if (S.status === "online" && Date.now() - (S.lastLive || 0) < 20000) return Promise.resolve(true);
  if (aliveCheck) return aliveCheck;
  aliveCheck = (async () => {
    const asked = Date.now();
    if (!S.es || S.es.readyState === 2) connect(); // the live stream died (iOS background): its reply must get through
    try { await relaySend({ cmd: "hello", ts: asked }); } catch { setStatus("offline"); return false; }
    for (const end = asked + (ms || 6000); Date.now() < end;) { if (S.lastLive >= asked) return true; await sleep(250); }
    if (S.lastLive >= asked) return true;
    setStatus("offline");
    return false;
  })().finally(() => { aliveCheck = null; });
  return aliveCheck;
}

async function onRelay(raw, live) {
  const m = await decrypt(raw, S.key);
  if (!m || typeof m !== "object") return;
  if (live) { S.lastLive = Date.now(); setStatus("online"); clearTimeout(S.initTimer); }
  if (m.type === "web_init") applyInit(m);
  else if (m.type === "state") applyTvState(m);
  else if (m.type === "addons") applyAddons(m);
  else if (m.type === "web_list") applyWebList(m);
  else if (m.type === "profile_photo") PH.onPiece(m);
  else if (m.type === "rd_resolve") {
    const w = resWait.get(m.req);
    if (w) w(m);
  }
  else if (m.type === "ask") {
    const w = askWait.get(m.req);
    if (w) w(m);
  }
  else if (m.type === "ack" && live) {
    const t = pending.get(m.req);
    if (t) { clearTimeout(t); pending.delete(m.req); toast(m.note || "Done on the TV", "ok"); }
    WLQ.acked(m.req);
  }
}

/** "state" (the TV's answer to hello) from the linked TV: its name, version and what plays. */
function applyTvState(m) {
  if (!S.link) return;
  tvRemember({ id: S.link.id, key: S.link.key, dev: m.device_id || "", name: m.device_name || "", label: m.tv_label || "", platform: m.platform || "", model: m.model || "", version: m.version || "", seen: m.ts || Date.now() });
  if ("now_playing" in m) nowSet(S.link.id, m.now_playing, m.ts);
  setStatus(S.status);
}
function applyInit(m) {
  const prev = S.init || {};
  if (S.link && (m.device_id || m.tv_label || m.platform)) {
    tvRemember({ id: S.link.id, key: S.link.key, dev: m.device_id || "", name: "", label: m.tv_label || "", platform: m.platform || "", version: m.version || "", seen: m.ts || Date.now() });
    if ("now_playing" in m) nowSet(S.link.id, m.now_playing, m.ts);
    setStatus(S.status);
  }
  delete m.rd_token; delete m.rd_expires_at; // older TVs sent a token: never kept
  // The Jarvis key is kept apart too: saved on this device only while "Use Jarvis on this device" is on.
  const hasJk = Object.prototype.hasOwnProperty.call(m, "jarvis_key");
  const jk = typeof m.jarvis_key === "string" ? m.jarvis_key.trim() : "";
  delete m.jarvis_key;
  // Lists belong to one profile (the reply says which; an older TV sends the active profile's without saying).
  const pid = PIDS.includes(m.profile) ? m.profile : (S.profile || "p1");
  const old = S.plists[pid];
  let listsChanged = false;
  if (!old || (m.ts || 0) >= (old.ts || 0)) {
    const L = { watchlist: m.watchlist || [], favorites: m.favorites || [], continue: m.continue || [],
      live_favorites: Array.isArray(m.live_favorites) ? m.live_favorites : (old && old.live_favorites) || [], ts: m.ts || 0,
      live_fav_at: Array.isArray(m.live_favorites) ? Date.now() : (old && old.live_fav_at) || 0 };
    WLQ.overlay(pid, L); // edits the TV hasn't confirmed yet stay as made here
    const sigL = (o) => JSON.stringify(o ? [o.watchlist, o.favorites, o.continue, o.live_favorites] : null);
    listsChanged = pid === (S.profile || "p1") && sigL(old) !== sigL(L);
    S.plists[pid] = L; savePlists();
  }
  delete m.watchlist; delete m.favorites; delete m.continue; delete m.live_favorites;
  if ((m.ts || 0) < (prev.ts || 0)) { if (listsChanged) onListsChanged(); return; }
  if (hasJk) { if (!jk) LS.del(JKEY); else if (jarvisLocalOn()) LS.set(JKEY, jk); }
  // Long lists come in separate messages: keep the ones we have until they arrive.
  if (!Array.isArray(m.addon_urls) && Array.isArray(prev.addon_urls)) m.addon_urls = prev.addon_urls;
  if (!Array.isArray(m.websites) && Array.isArray(prev.websites)) m.websites = prev.websites;
  const hadKey = !!keys().tmdb;
  const filtersChanged = prev.origin_filter !== m.origin_filter || prev.us_only !== m.us_only;
  const m3uChanged = (prev.m3u_url || "") !== (m.m3u_url || "");
  if (S.link) m.relay_id = S.link.id;
  S.init = m; saveInit();
  updateProfileUI();
  PH.onTv(m.photos, m.photos_removed);
  if (m3uChanged) LV.reset();
  if (!hadKey && keys().tmdb) { route(); return; }
  if (listsChanged || filtersChanged) onListsChanged();
  else { const n = parseRoute().path[0]; if (n === "profiles" || (n === "live" && m3uChanged)) route(); }
}
/** "web_list" follow-up messages ({req, profile, field, part, parts, items}): lists that didn't fit in web_init. */
function applyWebList(m) {
  if (!Array.isArray(m.items) || (m.field !== "websites" && m.field !== "live_favorites")) return;
  const pid = PIDS.includes(m.profile) ? m.profile : (S.profile || "p1");
  const k = m.field === "live_favorites" ? m.field + "@" + pid : m.field;
  let P = S.listParts[k];
  if (!P || P.req !== m.req) {
    if (P && (m.ts || 0) < P.ts) return;
    P = S.listParts[k] = { req: m.req, ts: m.ts || 0, parts: new Array(Math.max(1, Math.min(50, +m.parts || 1))).fill(null) };
  }
  P.parts[Math.max(0, Math.min(P.parts.length - 1, +m.part || 0))] = m.items;
  if (!P.parts.every(Boolean)) return;
  const all = [].concat(...P.parts);
  if (m.field === "websites") {
    if (!S.init) S.init = {};
    S.init.websites = all; saveInit(); // kept for the setup copy; the app has no Websites page
  } else {
    const L = S.plists[pid] || (S.plists[pid] = { watchlist: [], favorites: [], continue: [], ts: 0 });
    L.live_favorites = all; L.live_fav_at = Date.now(); savePlists();
    if (pid === (S.profile || "p1")) LV.redraw();
  }
}
/** "addons" follow-up messages ({req, part, parts, addon_urls}): joined, then saved with the rest of web_init. */
function applyAddons(m) {
  if (!Array.isArray(m.addon_urls)) return;
  let P = S.addonParts;
  if (!P || P.req !== m.req) {
    if (P && (m.ts || 0) < P.ts) return;
    P = S.addonParts = { req: m.req, ts: m.ts || 0, parts: new Array(Math.max(1, Math.min(50, +m.parts || 1))).fill(null) };
  }
  const i = Math.max(0, Math.min(P.parts.length - 1, +m.part || 0));
  P.parts[i] = m.addon_urls;
  if (P.parts.every(Boolean)) {
    if (!S.init) S.init = {};
    S.init.addon_urls = [].concat(...P.parts);
    saveInit();
  }
}

// ---------- the house (every TV), not one TV ----------
// Every TV keeps the house's setup on the Jarvis relay (cloudflare/relay, /house), so this app gets
// settings, lists and Live TV favorites with any TV on, or none. It needs the house link once: from any TV that
// answers, an invite, or a code from a TV (Settings > Network > Connect a phone).
let houseSyncing = null;
function syncHouse() {
  if (houseSyncing || !RC.ready()) return houseSyncing;
  houseSyncing = (async () => {
    const o = await RC.houseGet(); if (!o || !o.ts) return false;
    const pid = S.profile || "p1", lists = o.lists || {};
    // Other profiles' lists: kept for when this phone switches profile.
    for (const p of PIDS) {
      const l = lists[p]; if (!l || p === pid) continue;
      const old = S.plists[p];
      if (old && (old.ts || 0) >= o.ts) continue;
      S.plists[p] = { watchlist: l.watchlist || [], favorites: l.favorites || [], continue: l.continue || [], ts: o.ts,
        live_favorites: old && (old.live_fav_at || 0) > o.ts ? old.live_favorites : l.live_favorites || [], live_fav_at: Math.max(o.ts, (old && old.live_fav_at) || 0) };
      WLQ.overlay(p, S.plists[p]);
    }
    savePlists();
    if ((S.init && S.init.ts || 0) >= o.ts) return false;
    const mine = lists[pid] || {}, m = { ...o, type: "web_init", profile: pid, watchlist: mine.watchlist || [], favorites: mine.favorites || [], continue: mine.continue || [] };
    delete m.lists;
    const oldL = S.plists[pid];
    if (!oldL || (oldL.live_fav_at || 0) < o.ts) m.live_favorites = mine.live_favorites || [];
    applyInit(m);
    if (Array.isArray(m.live_favorites)) { S.plists[pid].live_fav_at = o.ts; savePlists(); }
    return true;
  })().finally(() => { houseSyncing = null; });
  return houseSyncing;
}
async function connectWithCode(code) {
  const tagOf = async (w) => b64u.enc(await sha("jarvis-pair|" + w + "|" + code)).slice(0, 22);
  const r = await fetch(`${JARVIS_RELAY}/house?h=${await tagOf("h")}&k=${await tagOf("k")}`, { cache: "no-store" });
  if (!r.ok) return false;
  const j = await r.json();
  const key = await crypto.subtle.importKey("raw", await sha("jarvis-pair-key|" + code), "AES-GCM", false, ["encrypt", "decrypt"]);
  const m = await decrypt(j.v, key);
  if (!m || m.type !== "house_link" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{20,}$/.test(String(m.house || ""))) return false;
  S.init = { ...(S.init || {}), house: m.house, ts: 0 }; saveInit();
  await syncHouse();
  return true;
}
// ---------- linked TVs (shared with the Control page) ----------
// The Control page keeps linked TVs in "mcdtv_tvs": [{id, key, name, house, dev?}]. "house" is "<house id>.<house key>".
const TVS_KEY = "mcdtv_tvs";
const HOUSE_RX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{20,}$/;
function tvsRead() { const a = readJSON(TVS_KEY); return Array.isArray(a) ? a.filter((t) => t && typeof t === "object" && t.id && t.key) : []; }
/**
 * Saves what a TV said about itself. One entry per TV (device id) and per link id, the last 10. Empty values
 * keep what is stored, except the label: a name removed on the TV goes away here too.
 */
function tvRemember(t) {
  let a = tvsRead();
  const i = a.findIndex((x) => x.id === t.id || (t.dev && x.dev === t.dev));
  if (i >= 0) {
    const keep = a[i];
    a = a.filter((x, j) => j !== i && x.id !== t.id && !(t.dev && x.dev === t.dev));
    a.push({ ...keep, ...Object.fromEntries(Object.entries(t).filter(([k, v]) => (v !== "" && v != null) || k === "label")) });
  } else a.push(t);
  LS.set(TVS_KEY, JSON.stringify(a.slice(-10)));
}
/** "Office TV" (the name J gave it), else "Fire TV". */
function tvName(t) { return (t && (t.label || t.name || t.platform)) || "TV"; }
/**
 * Names that tell the known TVs apart. A TV with its own name: "Office TV (Fire TV)". A TV with no name, or a name
 * another TV also has, adds its model: "Fire TV (AFTHY7ABBA)". If two still match, the first 4 letters of the
 * device id follow: "Fire TV (AFTSS) #VAT3".
 */
function tvNames(list) {
  const head = (t) => t.label || t.name || t.platform || "TV";
  const count = (f) => { const m = new Map(); for (const t of list) m.set(f(t), (m.get(f(t)) || 0) + 1); return m; };
  const heads = count(head);
  const mid = (t) => {
    const x = [];
    if (t.platform && t.platform !== head(t)) x.push(t.platform);
    if (t.model && (!t.label || heads.get(head(t)) > 1)) x.push(t.model);
    return head(t) + (x.length ? " (" + x.join(", ") + ")" : "");
  };
  const mids = count(mid);
  return new Map(list.map((t) => [t.id, mid(t) + (mids.get(mid(t)) > 1 ? " #" + String(t.dev || t.id).slice(0, 4).toUpperCase() : "")]));
}
/** "Office TV (Fire TV)" for lists, told apart from the other known TVs. */
function tvListName(t) { return (t && tvNames(tvsRead()).get(t.id)) || tvName(t); }
function linkedTv() { return S.link ? tvsRead().find((t) => t.id === S.link.id) : null; }
/** "Fire TV · Jarvis v0.2.192" for the TV header line. */
function tvDetail(t) { return t ? [t.label && t.platform ? t.platform : "", t.version ? "Jarvis v" + t.version : ""].filter(Boolean).join(" · ") : ""; }
function linkedTvName() { const t = linkedTv(); return t && (t.label || t.name || t.platform) ? tvName(t) : (S.init && S.init.tv_label) || ""; }
function tvOn(t) { return !!(t && t.seen && ((tvFindAt && t.seen >= tvFindAt) || Date.now() - t.seen < 90000)) || (S.link && t && t.id === S.link.id && S.status === "online"); }
function tvSeenText(t) {
  if (tvOn(t)) return "On now";
  if (!t.seen) return "Not seen yet";
  const d = new Date(t.seen), today = new Date().toDateString() === d.toDateString();
  return "Last seen " + (today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
}
// ---------- now playing, per TV ----------
const nowBy = new Map(); // link id -> {now, ts}
function nowSet(id, now, ts) {
  const prev = nowBy.get(id);
  if (prev && (prev.ts || 0) > (ts || 0)) return;
  nowBy.set(id, { now: now && now.name ? now : null, ts: ts || Date.now() });
  document.querySelectorAll(`[data-now="${id}"]`).forEach((el) => { el.textContent = nowText(id); });
}
function nowText(id) {
  const e = nowBy.get(id);
  if (!e) return "";
  if (!e.now) return "Nothing playing";
  const n = e.now, ep = n.media === "tv" && n.season > 0 ? ` S${n.season} E${n.episode}` : "";
  // The position is as of the last play or pause event; while playing, count forward from it.
  const posMs = n.playing && n.ts ? Math.min(n.position_ms + Math.max(0, Date.now() - n.ts), n.duration_ms || Infinity) : n.position_ms;
  const pos = n.duration_ms > 0 ? ` · ${fmtTime(Math.round(posMs / 1000))} / ${fmtTime(Math.round(n.duration_ms / 1000))}` : "";
  return (n.playing ? "Playing " : "Paused ") + n.name + ep + (n.media === "live" ? " (Live TV)" : "") + pos;
}
/**
 * What every TV plays: TVs post "tv_status" on the house topic on play, pause and stop (at most once per 10 s).
 * One read of the topic, cached 60 s, newest per TV. No polling loop. The linked TV's "state" is heard live too.
 */
let statusAt = 0, statusRun = null;
function nowFetchAll() {
  if (statusRun) return statusRun;
  if (Date.now() - statusAt < 60000) return Promise.resolve();
  const house = String((S.init && S.init.house) || "");
  if (!HOUSE_RX.test(house)) return Promise.resolve();
  statusAt = Date.now();
  statusRun = (async () => {
    try {
      const [hid, hk] = house.split(".");
      const key = await importKey(hk);
      const r = await fetch(RELAY + "mcdtv-" + hid + "-house/json?poll=1&since=12h", { cache: "no-store" });
      if (!r.ok) return;
      const best = new Map(); // device id -> {ts, now}
      for (const line of (await r.text()).split("\n")) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (!e || e.event !== "message" || typeof e.message !== "string") continue;
        const m = await decrypt(e.message, key);
        if (!m || m.type !== "tv_status" || typeof m.from !== "string" || !m.from) continue;
        const ts = +m.ts || (+e.time || 0) * 1000;
        const old = best.get(m.from);
        if (!old || ts >= old.ts) best.set(m.from, { ts, now: m.now });
      }
      const tvs = tvsRead();
      for (const [dev, b] of best) {
        const t = tvs.find((x) => x.dev === dev); if (!t) continue;
        nowSet(t.id, b.now, b.ts);
        if (b.ts > (t.seen || 0)) tvRemember({ id: t.id, key: t.key, dev, seen: b.ts }); // a status is a sign of life too
      }
      for (const t of tvs) if (!nowBy.has(t.id)) nowSet(t.id, null, 1);
    } catch {}
  })().finally(() => { statusRun = null; });
  return statusRun;
}
/** Every TV known here, the linked one first, then the ones seen most recently. */
function tvsAll() {
  const a = tvsRead().slice();
  a.sort((x, y) => (S.link && x.id === S.link.id ? -1 : S.link && y.id === S.link.id ? 1 : (y.seen || 0) - (x.seen || 0)));
  return a;
}
/** One row per TV: on or off, name and platform, version, last seen, what plays, and Use this TV. */
function tvRowsHTML(list, compact) {
  const names = tvNames(tvsRead());
  return list.map((t) => {
    const me = S.link && S.link.id === t.id, on = tvOn(t);
    // When it was last seen comes first, so it shows in the narrow picker too.
    const sub = [tvSeenText(t), me ? "Play on TV goes here" : "", t.version ? "v" + t.version : ""].filter(Boolean).join(" · ");
    return `<li><span class="pill ${on ? "ok" : "no"}">${on ? "ON" : "OFF"}</span><span style="flex:1;min-width:0"><b>${esc(names.get(t.id) || tvName(t))}</b><span class="muted">${esc(sub)}</span><br><span class="muted" data-now="${esc(t.id)}">${esc(nowText(t.id))}</span></span>${me ? "" : `<button class="btn small" data-act="usetv" data-id="${esc(t.id)}">Use this TV</button>`}</li>`;
  }).join("");
}
// ---------- TV picker (the pill in the header, when more than one TV is known) ----------
function tvPickerHTML() {
  const list = tvsAll();
  return `<h3>Play on TV and Open on TV go to</h3><ul class="netlist">${tvRowsHTML(list, true)}</ul>
    <div class="rowf" style="margin-top:10px;justify-content:space-between"><button class="btn small" data-act="findtvs">Find my TVs</button><a class="btn small" href="#/settings" data-act="closepick">Settings</a></div>`;
}
function openTvPicker() {
  const p = $("#tvpick"); if (!p) return;
  p.innerHTML = tvPickerHTML(); p.classList.remove("hidden");
  nowFetchAll();
}
function closeTvPicker() { const p = $("#tvpick"); if (p) p.classList.add("hidden"); }
document.addEventListener("click", (e) => {
  const pill = e.target.closest("#tvpill");
  if (pill) { if (tvsRead().length > 1) { e.preventDefault(); const p = $("#tvpick"); if (p && !p.classList.contains("hidden")) closeTvPicker(); else openTvPicker(); } return; }
  if (!e.target.closest("#tvpick")) closeTvPicker();
}, true);
window.addEventListener("hashchange", closeTvPicker);
/** No house link yet (no TV init, no code): take the one the Control page saved. A later TV init still wins. */
const UNLINKED_KEY = "mcdtv_web_unlinked";
function adoptHouse() {
  if (LS.get(UNLINKED_KEY)) return false;
  if (S.init && S.init.house) return false;
  const a = tvsRead(), mine = S.link && a.find((t) => t.id === S.link.id);
  const pick = [mine, ...a].find((t) => t && HOUSE_RX.test(String(t.house || "")));
  if (!pick) return false;
  S.init = S.init ? { ...S.init, house: pick.house } : { house: pick.house, ts: 0 };
  saveInit();
  return true;
}
// Find my TVs: ask on the house topic, each TV answers with its current link ("tv_link"). One run per 60 s.
const PHONE_KEY = "mcdtv_web_phone";
const phoneId = () => { let id = LS.get(PHONE_KEY); if (!/^[a-z0-9]{8,32}$/.test(id || "")) { id = newReq() + newReq(); LS.set(PHONE_KEY, id); } return id; };
const NO_TV = "No TV answered. TVs need the latest Jarvis update to answer here. Open Jarvis on a TV and try again.";
let tvFind = null, tvFindAt = 0, tvFindLast = null, tvAutoFind = false;
function findTvs() {
  if (tvFind) return tvFind;
  if (tvFindLast && Date.now() - tvFindAt < 60000) return Promise.resolve(tvFindLast);
  tvFindAt = Date.now();
  tvFind = (async () => {
    adoptHouse();
    const house = String((S.init && S.init.house) || "");
    if (!HOUSE_RX.test(house)) return { tvs: [], error: "nohouse" };
    const [hid, hk] = house.split(".");
    let key; try { key = await importKey(hk); } catch { return { tvs: [], error: "nohouse" }; }
    const topic = RELAY + "mcdtv-" + hid + "-house";
    try {
      const r = await fetch(topic, { method: "POST", body: await encrypt({ type: "tv_who", from: phoneId(), ts: Date.now() }, key) });
      if (!r.ok) return { tvs: [], error: "relay" };
    } catch { return { tvs: [], error: "relay" }; }
    await sleep(8000);
    let txt = "";
    try { const r = await fetch(topic + "/json?poll=1&since=12h", { cache: "no-store" }); if (!r.ok) return { tvs: [], error: "relay" }; txt = await r.text(); }
    catch { return { tvs: [], error: "relay" }; }
    const by = new Map();
    for (const line of txt.split("\n")) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (!e || e.event !== "message" || typeof e.message !== "string") continue;
      const m = await decrypt(e.message, key);
      if (!m || m.type !== "tv_link" || typeof m.from !== "string" || !m.from) continue;
      const lm = /^([a-z2-9]{10,40})\.([A-Za-z0-9_-]{40,50})$/.exec(String(m.link || ""));
      if (!lm) continue;
      const ts = +m.ts || (+e.time || 0) * 1000;
      const dev = m.from.slice(0, 64), old = by.get(dev);
      if (old && old.ts >= ts) continue;
      const clean = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
      const label = clean(m.label, 40), platform = clean(m.platform, 40);
      by.set(dev, { dev, id: lm[1], key: lm[2], name: label || clean(m.name, 40) || platform || "TV", label, platform, model: clean(m.model, 40), version: clean(m.version, 20), ts });
    }
    const tvs = [...by.values()].sort((a, b) => b.ts - a.ts);
    const cur = S.link && tvsRead().find((t) => t.id === S.link.id);
    if (!tvs.length) return { tvs, error: "" };
    // Shared with the Control page: same shape (id, key, name, house, dev, label, platform, model, version, seen).
    for (const t of tvs.slice().reverse()) tvRemember({ id: t.id, key: t.key, name: t.name, house, dev: t.dev, label: t.label, platform: t.platform, model: t.model, version: t.version, seen: t.ts });
    let switched = null;
    if (!(S.link && tvs.some((t) => t.id === S.link.id))) {
      // Same TV with a new link, or no TV linked yet: link it. A different TV that is on only shows in the list,
      // so a phone linked to a TV that is just off does not move to another room's TV by itself.
      const sameName = cur && cur.name ? tvs.filter((t) => t.name === cur.name) : [];
      // The same TV: its device id, else its name when only one TV that answered has it (two Fire TVs share a name).
      switched = (cur && cur.dev && tvs.find((t) => t.dev === cur.dev)) || (!(cur && cur.dev) && sameName.length === 1 ? sameName[0] : null) || (S.link ? null : tvs[0]);
      if (switched) {
        await useTv(switched);
        toast("Found your " + tvListName(switched) + ". Linked again.", "ok");
      } else if (S.status !== "online") {
        toast("Your TV is not answering. On now: " + tvs.map((t) => tvListName(t)).join(", ") + ". Use one in Settings > Your TVs.", "warn");
      }
    }
    return { tvs, error: "", switched: switched ? switched.id : "" };
  })().then((r) => r, () => ({ tvs: [], error: "relay" })).then((r) => { tvFindLast = r; if (r.error) tvFindAt = 0; return r; }).finally(() => { tvFind = null; });
  return tvFind;
}
/** Links this phone to a TV of the same house. Settings and lists are the house's, so they stay. */
async function useTv(t) {
  if (!t || !t.id || !t.key) return;
  if (S.init && S.init.house) { S.init.relay_id = t.id; saveInit(); }
  await pair({ id: t.id, key: t.key });
}
/** Once per app open, when the linked TV does not answer (or none is linked but the house is known). */
function autoFindTvs() {
  if (tvAutoFind || !(S.init && S.init.house)) return;
  tvAutoFind = true;
  findTvs().catch(() => {});
}
/** Settings > Your TVs: every TV known here, plus the result of the last Find my TVs. */
function tvFoundHTML(r) {
  let note = "";
  if (r && r.error === "nohouse") note = `<li><span class="pill no">!</span><span>Connect this phone to your house first: use Connect with a code below.</span></li>`;
  else if (r && r.error) note = `<li><span class="pill no">!</span><span>Couldn't reach the TV link. Check your internet and try again.</span></li>`;
  else if (r && !r.tvs.length) note = `<li><span class="pill no">!</span><span>${esc(NO_TV)}</span></li>`;
  const list = tvsAll();
  if (!list.length) return note || `<li><span class="pill">?</span><span>No TVs known here yet. Tap Find my TVs.</span></li>`;
  return note + tvRowsHTML(list, false);
}
async function askInit() {
  if (!S.link) return;
  clearTimeout(S.initTimer);
  // Offline unless the TV answered this ask (a session that saw the TV earlier must not stay "online").
  const asked = Date.now();
  S.initTimer = setTimeout(() => { if (!(S.lastLive >= asked)) setStatus("offline"); }, 8000);
  const cmd = { cmd: "web_init", req: newReq(), ts: Date.now() };
  if (S.profile) cmd.profile = S.profile; // that profile's lists; the TV's own profile is not changed
  try { await relaySend(cmd); } catch { setStatus("offline"); }
}

// Connection generation (STATE-MACHINES.md, "Web relay connection"): each connect() takes a number, and only the
// newest may attach its live stream. Two connects that overlapped (back from the background, then a tap on a
// source) used to open two EventSources and leak one; an unpair during the history poll left a stream open.
let connGen = 0;
async function connect() {
  const gen = ++connGen;
  if (S.es) { S.es.close(); S.es = null; }
  if (!S.link) { setStatus("none"); return; }
  setStatus("connecting");
  const linkId = S.link.id;
  const topic = RELAY + "mcdtv-" + linkId + "-out";
  // 1) recent replies (keys and lists while the TV is off), 2) live updates, 3) ask the TV for fresh ones.
  try {
    const t = await (await fetch(topic + "/json?poll=1&since=12h")).text();
    for (const line of t.trim().split("\n").filter(Boolean)) {
      try { const e = JSON.parse(line); if (e.event === "message") await onRelay(e.message, false); } catch {}
    }
  } catch {}
  if (gen !== connGen || !S.link || S.link.id !== linkId) return; // a newer connect() or an unpair took over
  const es = new EventSource(topic + "/sse");
  es.onmessage = (e) => { try { const ev = JSON.parse(e.data); if (ev.event === "message") onRelay(ev.message, true); } catch {} };
  S.es = es;
  askInit();
}

/** Sends a command to the TV and shows its answer (or a timeout) as a toast. */
async function remote(cmd, sending) {
  if (!S.link) { toast("Link your TV first: open Settings in this app.", "warn"); return false; }
  const req = newReq();
  cmd.req = req; cmd.ts = Date.now();
  // The target TV, by name: the command goes to that TV's own topic, and "to" makes every other TV ignore it.
  const target = linkedTv(); if (target && target.dev) cmd.to = target.dev;
  // Known to be off: say so sooner. The command still goes out in case the TV just came back.
  const wait = S.status === "offline" ? 5000 : 8000;
  pending.set(req, setTimeout(() => { pending.delete(req); toast((linkedTvName() || "Your TV") + " is not answering. Turn it on and open Jarvis.", "warn"); }, wait));
  if (sending) toast(linkedTvName() ? sending.replace("your TV", linkedTvName()) : sending);
  try { await relaySend(cmd); return true; }
  catch (e) { clearTimeout(pending.get(req)); pending.delete(req); toast("Couldn't reach the relay. Check your internet.", "warn"); return false; }
}

async function pair(l) {
  LS.del(UNLINKED_KEY);
  const changed = !S.link || S.link.id !== l.id || S.link.key !== l.key;
  S.link = l;
  LS.set(LINK_KEY, l.id + "." + l.key);
  if (!changed && S.key) return;
  if (S.init && S.init.relay_id && S.init.relay_id !== l.id) { S.init = null; LS.del(INIT_KEY); S.plists = {}; LS.del(PLISTS_KEY); LS.del(JKEY); LV.reset(); }
  try { S.key = await importKey(l.key); } catch { S.link = null; S.key = null; toast("That link is not valid.", "warn"); return; }
  adoptHouse();
  if (S.init) { S.init.relay_id = l.id; saveInit(); }
  connect();
}
// Unlinked on purpose: the TV list saved here must not link this browser again at the next open.
function unpair() {
  LS.set(UNLINKED_KEY, "1");
  connGen++; // a connect() still in its history poll must not attach a stream afterwards
  if (S.es) S.es.close();
  S.es = null; S.link = null; S.key = null; S.init = null; S.plists = {};
  LS.del(LINK_KEY); LS.del(INIT_KEY); LS.del(PLISTS_KEY); LS.del(JKEY); LV.reset();
  updateProfileUI();
  setStatus("none");
}

// ---------- toast ----------
let toastTimer = 0;
/** [undo]: a function; the message then has an Undo button. */
function toast(text, kind, undo) {
  const t = $("#toast");
  t.textContent = text;
  if (undo) { const b = document.createElement("button"); b.type = "button"; b.className = "undo"; b.textContent = "Undo"; b.addEventListener("click", () => { t.className = ""; undo(); }); t.append(b); }
  t.className = "on" + (kind ? " " + kind : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ""; }, kind === "ok" || kind === "warn" ? 4200 : 3000);
}

// ---------- TMDB ----------
const ASIA_C = new Set(["JP", "KR", "KP", "CN", "TW", "HK", "MO", "MN", "IN", "PK", "BD", "LK", "NP", "BT", "MV", "AF",
  "TH", "VN", "LA", "KH", "MM", "MY", "SG", "ID", "PH", "BN", "TL", "KZ", "UZ", "TM", "KG", "TJ"]);
const ASIA_L = new Set(["ja", "ko", "zh", "cn", "hi", "ta", "te", "ml", "kn", "mr", "bn", "pa", "gu", "ur", "or", "as",
  "th", "vi", "id", "ms", "tl", "km", "lo", "my", "mn", "ne", "si", "dz", "kk", "uz"]);
const MOVIE_GENRES = [[28, "Action"], [12, "Adventure"], [16, "Animation"], [35, "Comedy"], [80, "Crime"], [99, "Documentary"], [18, "Drama"],
  [10751, "Family"], [14, "Fantasy"], [36, "History"], [27, "Horror"], [10402, "Music"], [9648, "Mystery"], [10749, "Romance"],
  [878, "Sci-Fi"], [53, "Thriller"], [10752, "War"], [37, "Western"]];
const TV_GENRES = [[10759, "Action & Adventure"], [16, "Animation"], [35, "Comedy"], [80, "Crime"], [99, "Documentary"], [18, "Drama"],
  [10751, "Family"], [10762, "Kids"], [9648, "Mystery"], [10764, "Reality"], [10765, "Sci-Fi & Fantasy"], [10768, "War & Politics"], [37, "Western"]];
const LANGS = [["en", "English"], ["es", "Spanish"], ["fr", "French"], ["ko", "Korean"], ["ja", "Japanese"], ["hi", "Hindi"], ["it", "Italian"],
  ["de", "German"], ["pt", "Portuguese"], ["zh", "Chinese"], ["sv", "Swedish"], ["da", "Danish"], ["no", "Norwegian"], ["tr", "Turkish"], ["th", "Thai"], ["ta", "Tamil"]];
const SERVICES = [[8, "Netflix", "#b20710"], [9, "Prime Video", "#0f79af"], [337, "Disney+", "#0b2f8f"], [1899, "Max", "#1d2bd6"],
  [15, "Hulu", "#118a4e"], [350, "Apple TV+", "#2a2f3a"], [531, "Paramount+", "#0050d0"], [386, "Peacock", "#3a2c6e"],
  [283, "Crunchyroll", "#c2560c"], [43, "Starz", "#1c3f45"]];
const thisYear = new Date().getFullYear();

const tcache = new Map();
// The answers Home and its lists are made of are kept on this device (IndexedDB), so Home opens on slow Wi-Fi and stays
// when TMDB or the connection is down. A new answer is always asked for and used when it comes within KEEP.wait ms;
// else the kept one shows, and the new one is there next time. The key is never in what is kept.
const KEEP = (() => {
  const MAX = 140, DAYS = 30, wait = 1200, DBKEY = "tmdb_kept";
  const wanted = (path, params) => !(params && (params.append_to_response || params.query)) && /^\/(trending|discover|(movie|tv)\/(popular|now_playing|\d+)$)/.test(path);
  let map = null, timer = 0;
  const ready = Promise.race([IVkv().then((kv) => kv.get(DBKEY)), new Promise((r) => setTimeout(r, 800))])
    .then((o) => { map = new Map(Array.isArray(o) ? o.filter((e) => Date.now() - e[1].at < DAYS * 864e5) : []); }, () => { map = new Map(); });
  /** settings-start.js, which owns the database, loads after this file. */
  function IVkv() { return new Promise((r) => { const go = () => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go, { once: true }) : r(IV.kv)); go(); }); }
  return {
    wait, wanted,
    async get(k) { await ready; const e = map.get(k); return e ? e.data : null; },
    async put(k, data) {
      await ready; map.delete(k); map.set(k, { data, at: Date.now() });
      while (map.size > MAX) map.delete(map.keys().next().value);
      if (!timer) timer = setTimeout(() => { timer = 0; IV.kv.put(DBKEY, [...map]).catch(() => {}); }, 300);
    },
  };
})();
async function tmdb(path, params) {
  const k = keys().tmdb;
  if (!k) { const e = new Error("No TMDB key yet"); e.code = "NOKEY"; throw e; }
  const p = new URLSearchParams({ language: "en-US" });
  for (const [a, b] of Object.entries(params || {})) if (b !== undefined && b !== null && b !== "") p.set(a, String(b));
  const headers = {};
  if (k.length > 40) headers.Authorization = "Bearer " + k; else p.set("api_key", k);
  const url = TMDB + path + "?" + p.toString();
  const c = tcache.get(url);
  if (c && Date.now() - c.at < 600000) return c.data;
  p.delete("api_key");
  const kk = KEEP.wanted(path, params) ? path + "?" + p : "";
  const fresh = (async () => {
    let r;
    try { r = await fetch(url, { headers }); } catch { throw new Error(NO_NET); }
    if (!r.ok) { const e = new Error(r.status === 401 ? "The TMDB key was rejected." : "TMDB error " + r.status); e.refused = r.status === 401; e.harmless = r.status === 404; throw e; }
    stampOk("tmdb");
    const data = await r.json();
    tcache.set(url, { data, at: Date.now() });
    if (tcache.size > 400) tcache.delete(tcache.keys().next().value);
    if (kk) KEEP.put(kk, data);
    return data;
  })();
  if (!kk) return fresh;
  fresh.catch(() => {}); // it can fail while the kept answer is being read; whoever waits for it below still hears of it
  const old = await KEEP.get(kk);
  if (!old) return fresh;
  return Promise.race([fresh.catch((e) => { if (e.refused) throw e; return old; }), new Promise((r) => setTimeout(() => r(old), KEEP.wait))]);
}
const NO_NET = "No internet connection.";
function norm(o, forced) {
  if (!o || o.adult === true) return null; // adult titles are never shown
  const type = forced || o.media_type;
  if (type !== "movie" && type !== "tv") return null;
  const date = o.release_date || o.first_air_date || "";
  const oc = (o.origin_country || o.production_countries || []).map((v) => (typeof v === "string" ? v : v && v.iso_3166_1)).filter(Boolean);
  return {
    id: o.id, type, name: o.title || o.name || "Untitled", overview: o.overview || "",
    poster: o.poster_path || null, backdrop: o.backdrop_path || null, rating: o.vote_average || 0,
    votes: o.vote_count || 0, year: date.slice(0, 4), date, oc, lang: o.original_language || "",
    genres: Array.isArray(o.genre_ids) ? o.genre_ids : (o.genres || []).map((g) => g && g.id).filter(Boolean),
  };
}
/**
 * What the Kids profile may see: movies with a US rating of G or PG, shows in TMDB's Kids genre, nothing without a
 * rating. The TV has the same rule (data/KidsRule.kt). `api` applies it to every list and to the title page itself.
 */
const KIDS = {
  GENRE: 10762, GENRES: new Set([16, 10751, 12, 35, 14, 10762]), BLOCKED: "This title is not on the Kids profile.",
  movieOk(certs) { const r = certs.map((c) => String(c || "").trim().toUpperCase()).filter((c) => c && c !== "NR"); return r.length > 0 && r.every((c) => c === "G" || c === "PG"); },
  showOk: (genres) => (genres || []).some((g) => +g === KIDS.GENRE),
  /** A discover request limited to what Kids may see. "G|PG" leaves unrated movies out; "lte PG" does not. */
  params(type, params) {
    const p = { ...params };
    if (type === "movie") { delete p["certification.lte"]; p.certification_country = "US"; p.certification = "G|PG"; return p; }
    const g = String(p.with_genres || ""); // a comma means "and"; an "or" list (a|b) can't be mixed with it
    p.with_genres = !g || g.includes("|") ? String(KIDS.GENRE) : g.split(",").includes(String(KIDS.GENRE)) ? g : g + "," + KIDS.GENRE;
    return p;
  },
  certs(rd) { const us = ((rd && rd.results) || []).find((x) => x.iso_3166_1 === "US"); return ((us && us.release_dates) || []).map((d) => d.certification); },
  seen: new Map(),
  /** One title. A movie's rating is one small request; a failed request means no. */
  async ok(t) {
    if (t.type === "tv") return KIDS.showOk(t.genres);
    if (KIDS.seen.has(t.id)) return KIDS.seen.get(t.id);
    try { const ok = KIDS.movieOk(KIDS.certs(await tmdb(`/movie/${t.id}/release_dates`))); KIDS.seen.set(t.id, ok); return ok; } catch { return false; }
  },
  /** `list` as the active profile may see it. */
  async filter(list) {
    if (!isKids()) return list;
    const ok = await mapPool(list, 8, KIDS.ok);
    return list.filter((_, i) => ok[i]);
  },
};
const movieGenres = () => (isKids() ? MOVIE_GENRES.filter(([id]) => KIDS.GENRES.has(id)) : MOVIE_GENRES);
const tvGenres = () => (isKids() ? TV_GENRES.filter(([id]) => KIDS.GENRES.has(id)) : TV_GENRES);
/** Mirrors Title.allowedByOrigin in Tmdb.kt. */
function allowed(t) {
  const f = origin();
  if (f === "us") return t.oc.length ? t.oc.includes("US") : t.lang === "en";
  if (f === "no_asia") return !t.oc.some((c) => ASIA_C.has(c)) && !ASIA_L.has(t.lang);
  return true;
}
function toList(arr, forced, filter = true) { return (arr || []).map((o) => norm(o, forced)).filter(Boolean).filter((t) => !filter || allowed(t)); }
const region = () => (usOnly() ? { region: "US" } : {});
/** This phone's own date: the UTC one is a day ahead in the evening. */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const api = {
  trending: (type = "all", page = 1) => isKids() ? (type === "tv" ? api.kidsShows(page) : api.kidsMovies(10751, false, page)) : tmdb(`/trending/${type}/week`, { page }).then((d) => toList(d.results, type === "all" ? null : type)),
  popular: (type, page = 1) => isKids() ? (type === "tv" ? api.kidsShows(page) : api.kidsMovies(10751, false, page)) : tmdb(`/${type}/popular`, { ...region(), page }).then((d) => toList(d.results, type)),
  discover(type, params, page = 1, filter = true) {
    const p = { sort_by: "popularity.desc", ...params, page, include_adult: "false" };
    if (filter && origin() === "us" && !p.with_origin_country) p.with_origin_country = "US";
    if (usOnly() && !p.watch_region) p.watch_region = "US";
    const kids = isKids();
    return tmdb(`/discover/${type}`, kids ? KIDS.params(type, p) : p).then((d) => toList(d.results, type, filter).filter((t) => !kids || type === "movie" || KIDS.showOk(t.genres)));
  },
  top: (type, page = 1) => api.discover(type, {
    sort_by: "vote_average.desc", "vote_count.gte": type === "movie" ? "2500" : "800", with_origin_country: "US",
    ...(type === "movie" ? { certification_country: "US", certification: "G|PG|PG-13|R" } : {}),
  }, page),
  nowPlaying: (page = 1) => isKids() ? api.discover("movie", { "primary_release_date.gte": new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10) }, page) : tmdb("/movie/now_playing", { ...region(), page }).then((d) => toList(d.results, "movie")),
  newShows: (page = 1) => api.discover("tv", { sort_by: "first_air_date.desc", "first_air_date.lte": today(), "vote_count.gte": "20" }, page),
  byYear: (type, y, page = 1) => api.discover(type, type === "movie" ? { primary_release_year: y } : { first_air_date_year: y }, page),
  // Picking a language is an explicit choice, so no origin filter (as on the TV).
  byLang: (type, lang, page = 1) => api.discover(type, { with_original_language: lang, "vote_count.gte": "20" }, page, false),
  byGenre: (type, g, page = 1) => api.discover(type, { with_genres: g }, page),
  byService: (type, prov, page = 1) => api.discover(type, { with_watch_providers: prov, watch_region: "US", with_watch_monetization_types: "flatrate" }, page),
  async search(q) {
    const d = await tmdb("/search/multi", { query: q, include_adult: "false" });
    const res = d.results || [];
    return {
      titles: await KIDS.filter(toList(res.filter((o) => o.media_type !== "person"), null)),
      people: res.filter((o) => o.media_type === "person" && !o.adult),
    };
  },
  // Kids profile rows (Tmdb.kidsMovies / kidsShows on the TV).
  kidsMovies: (genre = 10751, topRated = false, page = 1) => api.discover("movie", {
    with_genres: genre, certification_country: "US", certification: "G|PG",
    ...(topRated ? { sort_by: "vote_average.desc", "vote_count.gte": "500" } : { "vote_count.gte": "100" }),
  }, page),
  kidsShows: (page = 1) => api.discover("tv", { with_genres: "10762", "vote_count.gte": "20" }, page),
  // The title page and playback both start here: on Kids a title outside the rule does not open, whatever led to it.
  async details(type, id) {
    const kids = isKids();
    const d = await tmdb(`/${type}/${id}`, { append_to_response: "credits,similar,external_ids,videos,watch/providers" + (kids && type === "movie" ? ",release_dates" : "") });
    if (kids && !(type === "tv" ? KIDS.showOk((d.genres || []).map((g) => g.id)) : KIDS.movieOk(KIDS.certs(d.release_dates)))) throw new Error(KIDS.BLOCKED);
    return d;
  },
  lite: (type, id) => tmdb(`/${type}/${id}`),
  season: (id, n) => tmdb(`/tv/${id}/season/${n}`),
  person: (id) => tmdb(`/person/${id}`, { append_to_response: "combined_credits" }),
};
async function mapPool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } }
  }));
  return out;
}
/** List ids from the TV -> cards. The user's own lists are not origin-filtered. */
async function refsToTitles(refs, cap) {
  let err = null;
  const got = (await mapPool(refs.slice(0, cap), 6, async (r) => {
    try { const t = norm(await api.lite(r.type, r.id), r.type); if (t) t.ref = r; return t; } catch (e) { err = e; return null; }
  })).filter(Boolean);
  if (!got.length && err) throw err; // nothing could be loaded: say so, instead of an empty list
  return got;
}
async function mdbRatings(type, id) {
  const k = keys().mdb; if (!k) return null;
  try {
    const r = await fetch(`https://mdblist.com/api/?apikey=${encodeURIComponent(k)}&tm=${id}&m=${type === "tv" ? "show" : "movie"}`);
    if (!r.ok) return null;
    const o = await r.json();
    const num = (src) => { const x = (o.ratings || []).find((v) => v && v.source === src && v.value != null && +v.value > 0); return x ? +x.value : null; };
    return { imdb: num("imdb"), rt: num("tomatoes"), aud: num("popcorn") || num("tomatoesaudience"), meta: num("metacritic") };
  } catch { return null; }
}

// ---------- small render helpers ----------
const typeLabel = (t) => (t === "tv" ? "Series" : "Movie");
function imgTag(path, size, alt) { return path ? `<img loading="lazy" decoding="async" src="${IMG + size + path}" alt="${esc(alt || "")}" onerror="this.remove()">` : ""; }
function fmtRuntime(m) { if (!m) return ""; const h = Math.floor(m / 60), r = m % 60; return h ? `${h}h${r ? " " + r + "m" : ""}` : `${r}m`; }
function fmtDate(d) { if (!d) return ""; const x = new Date(d + "T12:00:00"); return isNaN(x) ? d : x.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); }
function posterCard(t) {
  const r = t.rating ? `<span class="badge"><span class="s">&#9733;</span> ${t.rating.toFixed(1)}</span>` : "";
  const w = inWL(t.type, t.id) ? `<span class="wlmark" title="In your watchlist">&#10003;</span>` : "";
  return `<a class="card" href="#/title/${t.type}/${t.id}" aria-label="${esc(t.name)}${t.year ? ", " + t.year : ""}">
    <div class="poster">${t.poster ? "" : `<div class="ph">${esc(t.name)}</div>`}${imgTag(t.poster, "w342", "")}${r}${w}</div>
    <div class="cap">${esc(t.name)}</div><div class="sub">${esc([t.year, typeLabel(t.type)].filter(Boolean).join(" · "))}</div></a>`;
}
function contCard(t) {
  const r = t.ref || {};
  const label = t.type === "tv" && r.season > 0 ? `${r.next ? "Up next: " : ""}S${r.season} E${r.episode}` : typeLabel(t.type);
  const pct = Math.round(Math.max(0, Math.min(1, +r.progress || 0)) * 100);
  return `<div class="wcard"><a href="#/title/${t.type}/${t.id}" aria-label="${esc(t.name)}, ${esc(label)}">
    <div class="wimg">${imgTag(t.backdrop || t.poster, "w780", "")}<div class="prog"><i style="width:${pct}%"></i></div></div>
    <div class="cap">${esc(t.name)}</div><div class="sub">${esc(label)}${pct ? " · " + pct + "% watched" : ""}</div></a>
    <button class="miniplay" ${playAttrs(t, r.season, r.episode)} aria-label="Resume ${esc(t.name)} on TV" title="Resume on TV">&#9654;</button>
    <button class="contx" data-act="contdel" data-type="${t.type}" data-id="${t.id}" data-name="${esc(t.name)}" aria-label="Remove ${esc(t.name)} from Continue Watching" title="Remove">&#215;</button></div>`;
}
function personCard(p) {
  const initials = String(p.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
  return `<a class="pcard" href="#/person/${p.id}" aria-label="${esc(p.name)}">
    <div class="face">${p.profile_path ? imgTag(p.profile_path, "w185", "") : esc(initials)}</div>
    <div class="cap">${esc(p.name)}</div><div class="sub">${esc(p.character || p.job || p.known_for_department || "")}</div></a>`;
}
function playAttrs(t, season, episode) {
  let a = `data-act="play" data-type="${t.type}" data-id="${t.id}" data-name="${esc(t.name)}"`;
  if (t.type === "tv" && season > 0 && episode > 0) a += ` data-season="${season}" data-episode="${episode}"`;
  return a;
}
/** "Play here" (this phone or computer): opens the source list for the title or episode. */
function hereAttrs(t, season, episode) {
  let a = `data-act="playhere" data-type="${t.type}" data-id="${t.id}"`;
  if (t.type === "tv" && season > 0 && episode > 0) a += ` data-season="${season}" data-episode="${episode}"`;
  return a;
}
function wlButton(t) {
  const on = inWL(t.type, t.id);
  return `<button class="btn" data-act="wl" data-type="${t.type}" data-id="${t.id}" data-name="${esc(t.name)}" data-poster="${esc(t.poster || "")}" data-backdrop="${esc(t.backdrop || "")}" data-year="${esc(t.year || "")}" aria-pressed="${on}">${on ? "&#10003; In Watchlist" : "+ Watchlist"}</button>`;
}
function rowShell(id, title, href, wide) {
  const sk = Array.from({ length: 8 }, () => `<div class="sk ${wide ? "sk-wide" : "sk-poster"}"></div>`).join("");
  return `<section class="row" id="row-${id}"><div class="row-h"><h2>${esc(title)}</h2>${href ? `<a href="${href}">See all &#8250;</a>` : ""}</div>
    <button class="arr l" aria-label="Scroll left" tabindex="-1">&#8249;</button><div class="scroller">${sk}</div><button class="arr r" aria-label="Scroll right" tabindex="-1">&#8250;</button></section>`;
}
/** [what]: the row's titles as a promise, or a function that asks for them (then a failed row can be tried again). */
async function fillRow(id, what, cardFn, tok, emptyText) {
  const row = document.getElementById("row-" + id); if (!row) return;
  const again = typeof what === "function" ? what : null;
  try {
    const items = await (again ? again() : what);
    if (tok !== routeTok || !row.isConnected) return;
    const sc = row.querySelector(".scroller, .empty");
    if (!items || !items.length) { if (emptyText) sc.outerHTML = `<div class="empty">${esc(emptyText)}</div>`; else row.classList.add("hidden"); return; }
    sc.outerHTML = `<div class="scroller">${items.map(cardFn).join("")}</div>`;
    const x = (rowMem.get(curHash) || {})[row.id]; if (x) row.querySelector(".scroller").scrollLeft = x;
  } catch (e) {
    // Home could not load at all: its banner says why, once.
    if ((e.refused || e.message === NO_NET) && await homeDead) { row.classList.add("hidden"); return; }
    if (tok !== routeTok || !row.isConnected) return;
    const sc = row.querySelector(".scroller, .empty"); if (!sc) return;
    sc.outerHTML = `<div class="empty" data-failed>${esc(e.message || "Couldn't load this row.")}${again ? ` <button class="btn small" type="button">Try again</button>` : ""}</div>`;
    const b = row.querySelector(".empty button"); if (b) b.addEventListener("click", () => { b.disabled = true; fillRow(id, what, cardFn, tok, emptyText); });
  }
}
function gridSkeleton(n) { return `<div class="grid">${Array.from({ length: n }, () => `<div class="sk sk-poster"></div>`).join("")}</div>`; }
function noKeyHTML() {
  if (S.link && S.status !== "offline") {
    return `<div class="notice"><div class="spinner"></div><h2>Getting set up with your TV</h2><p class="muted">Jarvis on the TV sends this app its TMDB key. Make sure Jarvis is open on the TV.</p></div>`;
  }
  return `<div class="notice"><h2>Posters and info need a TMDB key</h2>
    <p class="muted">${S.link ? "Your TV didn't answer. Open Jarvis on the TV, or add a TMDB key in Settings." : "Link your TV, or add your own free TMDB key in Settings."}</p>
    <div class="actions"><a class="btn primary" href="#/settings">Open Settings</a>${S.link ? `<button class="btn" data-act="retry">Try again</button>` : `<a class="btn" href="#/pair">Link your TV</a>`}</div></div>`;
}

// ---------- router ----------
let routeTok = 0, heroTimer = 0, curHash = "";
const scrollMem = new Map();
/** Back to where this page was scrolled. Rows fill in at their own pace, so it keeps trying for 5 s, until it gets there or
 * the person scrolls. */
function returnTo(y, tok) {
  let stop = false;
  const off = () => { stop = true; }, evs = ["touchstart", "wheel", "keydown", "pointerdown"];
  evs.forEach((e) => window.addEventListener(e, off, { once: true, passive: true }));
  const t0 = Date.now(), step = () => {
    if (stop || tok !== routeTok) return;
    window.scrollTo(0, y);
    if (Date.now() - t0 < (window.scrollY >= y - 4 ? 2500 : 5000)) setTimeout(step, 100); else evs.forEach((e) => window.removeEventListener(e, off));
  };
  setTimeout(step, 60);
}
const rowMem = new Map(); // page -> {row id: how far it was scrolled sideways}
// The connection is back: a Home that could not load, or has a row that could not, loads again.
window.addEventListener("online", () => { if ((parseRoute().path[0] || "home") === "home" && $("#view [data-failed]")) route(); });
function parseRoute() {
  const h = location.hash.replace(/^#/, "");
  if (!h.startsWith("/")) return { path: [], q: new URLSearchParams() };
  const [p, qs] = h.slice(1).split("?");
  return { path: p.split("/").filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs || "") };
}
function setActive(name) {
  $$("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === name;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}
async function route() {
  const l = parseLink(location.hash);
  if (l) {
    history.replaceState(null, "", location.pathname + location.search + "#/");
    await pair(l);
    toast("Linked to your TV", "ok");
  }
  if (curHash) {
    scrollMem.set(curHash, window.scrollY);
    rowMem.set(curHash, Object.fromEntries($$("#view .row").map((r) => [r.id, ($(".scroller", r) || {}).scrollLeft || 0]).filter((x) => x[1])));
  }
  curHash = location.hash || "#/";
  clearInterval(heroTimer);
  const tok = ++routeTok;
  const v = $("#view");
  const { path, q } = parseRoute();
  const name = path[0] || "home";
  // Leaving the player: save the position and stop the video before the page is replaced.
  if (S.cleanup) { const c = S.cleanup; S.cleanup = null; try { c(); } catch {} }
  LV.closePlayer();
  document.body.classList.toggle("playmode", name === "play");
  setActive(name);
  if (name === "welcome") { renderWelcome(v); setActive("settings"); return; }
  const needsKey = !["settings", "pair", "profiles", "live"].includes(name);
  if (!S.link && !keys().tmdb && !["settings", "pair"].includes(name)) { renderPair(v); setActive("settings"); return; }
  window.scrollTo(0, 0);
  // "Who's watching?" on first open (and from the profile button in the header).
  if (name === "profiles" || (!S.profile && !["settings", "pair"].includes(name))) {
    renderProfiles(v, name === "profiles" ? q.get("next") || "" : curHash);
    return;
  }
  if (needsKey && !keys().tmdb) { v.innerHTML = noKeyHTML(); return; }
  // Resume positions from the house's other devices (Continue Watching, Resume, where playback starts).
  if (["home", "list", "title", "sources"].includes(name)) RC.refresh();
  switch (name) {
    case "home": renderHome(v, tok); break;
    case "browse": path[1] ? renderGrid(v, tok, path[1], q) : renderBrowse(v, tok); break;
    case "search": renderSearch(v, tok, q.get("q") || ""); break;
    case "title": renderTitle(v, tok, path[1] === "tv" ? "tv" : "movie", +path[2] || 0); break;
    case "person": renderPerson(v, tok, +path[1] || 0); break;
    case "sources": renderSources(v, tok, path[1] === "tv" ? "tv" : "movie", +path[2] || 0, q); break;
    case "play": renderPlayer(v, tok, path[1] === "tv" ? "tv" : "movie", +path[2] || 0, q); break;
    case "list": renderList(v, tok, q.get("tab") || "watchlist"); break;
    case "settings": renderSettings(v); break;
    case "live": LV.show(v, tok); break;
    case "pair": renderPair(v); break;
    default: renderHome(v, tok);
  }
  const saved = scrollMem.get(curHash);
  if (saved) returnTo(saved, tok);
}
