"use strict";
// Jarvis web app, title-play.js. Titles and playback: Title page, Play here, addons, Real-Debrid, resume, Sources, Player, Person, My List.
// Classic scripts, loaded in order, share one global scope: top-level code may only use what this or an earlier file defines.
// const BUILD lives in index.html. Change it with: node tools/webtest/bump-build.mjs

// ---------- Title page ----------
function pickTrailer(arr) {
  const vids = (arr || []).filter((x) => x && /youtube/i.test(x.site || "") && x.key);
  const tr = vids.filter((x) => x.type === "Trailer");
  const p = tr.find((x) => x.official) || tr[0] || vids.find((x) => x.type === "Teaser");
  return p ? p.key : null;
}
async function renderTitle(v, tok, type, id) {
  v.innerHTML = `<div class="tp"><div class="tp-bd sk" style="border-radius:0"></div><div class="tp-inner"><div class="tp-info">
    <div class="sk sk-line" style="width:60%;height:38px"></div><div class="sk sk-line" style="width:40%"></div><div class="sk sk-line" style="width:90%"></div><div class="sk sk-line" style="width:80%"></div></div></div></div>`;
  let d;
  try { d = await api.details(type, id); } catch (e) {
    if (tok === routeTok) v.innerHTML = `<div class="notice"><h2>Couldn't load this title</h2><p class="muted">${esc(e.message)}</p><button class="btn" data-act="reload">Try again</button></div>`;
    return;
  }
  const similar = await KIDS.filter(toList(d.similar && d.similar.results, type));
  if (tok !== routeTok) return;
  const t = norm(d, type);
  if (!t) { v.innerHTML = `<div class="notice"><h2>Not available</h2></div>`; return; }
  document.title = t.name + " | Jarvis";
  const genres = (d.genres || []).map((g) => g.name);
  const runtime = type === "movie" ? d.runtime : (d.episode_run_time || [])[0];
  const seasons = (d.seasons || []).filter((s) => s.season_number > 0);
  const trailer = pickTrailer(d.videos && d.videos.results);
  const cast = ((d.credits && d.credits.cast) || []).slice(0, 24);
  const directors = ((d.credits && d.credits.crew) || []).filter((c) => c.job === "Director").map((c) => c.name).slice(0, 2);
  const creators = (d.created_by || []).map((c) => c.name).slice(0, 2);
  const cont = contFor(type, id);
  const resumeLabel = cont && type === "tv" && cont.season > 0 ? `&#9654; Resume S${cont.season} E${cont.episode} on TV` : cont ? "&#9654; Resume on TV" : "&#9654; Play on TV";
  const meta = [t.year, type === "tv" ? (seasons.length ? seasons.length + (seasons.length === 1 ? " season" : " seasons") : "Series") : "Movie",
    fmtRuntime(runtime), genres.slice(0, 3).join(", ")].filter(Boolean);
  v.innerHTML = `<div class="tp">
    <div class="tp-bd" style="${t.backdrop ? `background-image:url('${IMG}w1280${t.backdrop}')` : ""}"></div>
    <div class="tp-inner">
      <div class="tp-poster">${imgTag(t.poster, "w342", t.name)}</div>
      <div class="tp-info">
        <h1>${esc(t.name)}</h1>
        <div class="tp-meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</div>
        <div class="scores">${t.rating ? `<span class="score"><span class="k">TMDB</span>${t.rating.toFixed(1)}</span>` : ""}<span id="mdbScores"></span></div>
      </div>
    </div>
    <div class="page" style="padding-top:4px">
      ${d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ""}
      <p class="overview">${esc(t.overview || "No description yet.")}</p>
      <div class="actions">
        <button class="btn primary" ${hereAttrs(t, cont && cont.season, cont && cont.episode)}>&#9654; Play here</button>
        <button class="btn" ${playAttrs(t, cont && cont.season, cont && cont.episode)}>${resumeLabel}</button>
        <button class="btn" data-act="open" data-type="${type}" data-id="${id}" data-name="${esc(t.name)}">Open on TV</button>
        ${wlButton(t)}
        ${trailer ? `<button class="btn" data-act="trailer">Trailer</button>` : ""}
      </div>
      ${directors.length ? `<div class="prov">Directed by <b>${esc(directors.join(", "))}</b></div>` : creators.length ? `<div class="prov">Created by <b>${esc(creators.join(", "))}</b></div>` : ""}
      ${trailer ? `<div class="section-h" id="trailerH"><h2>Trailer</h2></div><button class="trailer" id="trailerBox" data-yt="${esc(trailer)}" aria-label="Play trailer">
        <img loading="lazy" src="https://i.ytimg.com/vi/${encodeURIComponent(trailer)}/hqdefault.jpg" alt=""><span class="pb">&#9654;</span></button>` : ""}
      ${type === "tv" && seasons.length ? `<div class="section-h"><h2>Episodes</h2></div><div class="chips" id="seasonChips">${seasons.map((s) => `<button class="chip" data-season="${s.season_number}">${esc(s.name || "Season " + s.season_number)}</button>`).join("")}</div><div class="eps" id="eps"></div>` : ""}
    </div>
    ${cast.length ? `<section class="row"><div class="row-h"><h2>Cast</h2></div><button class="arr l" tabindex="-1" aria-label="Scroll left">&#8249;</button><div class="scroller">${cast.map(personCard).join("")}</div><button class="arr r" tabindex="-1" aria-label="Scroll right">&#8250;</button></section>` : ""}
    ${similar.length ? `<section class="row"><div class="row-h"><h2>More Like This</h2></div><button class="arr l" tabindex="-1" aria-label="Scroll left">&#8249;</button><div class="scroller">${similar.map(posterCard).join("")}</div><button class="arr r" tabindex="-1" aria-label="Scroll right">&#8250;</button></section>` : ""}
  </div>`;
  // MDBList scores (IMDb, Rotten Tomatoes) when a key exists.
  mdbRatings(type, id).then((r) => {
    const el = $("#mdbScores"); if (!r || !el || tok !== routeTok) return;
    el.outerHTML = [r.imdb ? `<span class="score imdb"><span class="k">IMDb</span>${r.imdb.toFixed(1)}</span>` : "",
      r.rt ? `<span class="score rt"><span class="k">RT</span>${Math.round(r.rt)}%</span>` : "",
      r.aud ? `<span class="score rt"><span class="k">Audience</span>${Math.round(r.aud)}%</span>` : "",
      r.meta ? `<span class="score"><span class="k">Metacritic</span>${Math.round(r.meta)}</span>` : ""].join("");
  });
  if (type === "tv" && seasons.length) {
    const start = cont && seasons.some((s) => s.season_number === cont.season) ? cont.season : seasons[0].season_number;
    const chips = $("#seasonChips", v);
    chips.addEventListener("click", (e) => { const b = e.target.closest("[data-season]"); if (b) loadSeason(+b.dataset.season); });
    let seasonTok = 0;
    async function loadSeason(n) {
      const my = ++seasonTok;
      $$("[data-season]", chips).forEach((b) => b.classList.toggle("on", +b.dataset.season === n));
      const eps = $("#eps", v);
      eps.innerHTML = Array.from({ length: 3 }, () => `<div class="sk" style="height:96px"></div>`).join("");
      try {
        const s = await api.season(id, n);
        if (tok !== routeTok || my !== seasonTok) return; // another season was picked meanwhile
        const list = s.episodes || [];
        eps.innerHTML = list.length ? list.map((e) => {
          const isResume = cont && cont.season === n && cont.episode === e.episode_number;
          return `<div class="ep${isResume ? " resume" : ""}"><div class="still">${imgTag(e.still_path, "w300", "")}</div>
            <div class="body"><div class="t">${e.episode_number}. ${esc(e.name || "Episode " + e.episode_number)}</div>
            <div class="d">${esc([fmtDate(e.air_date), e.runtime ? e.runtime + "m" : ""].filter(Boolean).join(" · "))}${isResume ? ` · <span style="color:var(--bright)">Up next for you</span>` : ""}</div>
            <p class="o">${esc(e.overview || "")}</p>
            <div class="btns"><button class="btn small primary" ${hereAttrs(t, n, e.episode_number)}>&#9654; Play here</button>
            <button class="btn small${isResume ? " blue" : ""}" ${playAttrs(t, n, e.episode_number)}>&#9654; ${isResume ? "Resume" : "Play"} on TV</button></div></div></div>`;
        }).join("") : `<p class="muted">No episodes listed yet.</p>`;
      } catch (err) { if (tok === routeTok && my === seasonTok) eps.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
    }
    loadSeason(start);
  }
}
function playTrailer() {
  const box = $("#trailerBox"); if (!box) return;
  box.scrollIntoView({ behavior: "smooth", block: "center" });
  if (box.querySelector("iframe")) return;
  const k = encodeURIComponent(box.dataset.yt);
  box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${k}?autoplay=1&rel=0&playsinline=1" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

// Play here: plays on this phone or computer with your own addons and Real-Debrid account,
// the same way the TV does (Addons.kt, StreamInfo.kt, RealDebrid.kt).

// >>> StreamInfo port (mirrors Addons.parse and StreamInfo.kt; unit-tested in node)
const SI = (() => {
  const qualityRx = /(2160p|4k|1080p|720p|480p)/i;
  const sizeRx = /([0-9]+(?:\.[0-9]+)?)\s?(GB|MB)/i;
  const pixels4k = /(2160p|\b4k\b)/i;
  const res4k = /(2160p|\b4k\b|\buhd\b)/i;
  const res1080 = /1080[pi]/i;
  const res720 = /720p/i;
  const resSd = /(480p|576p|360p|\bsd\b|dvdrip)/i;
  const remux = /remux/i;
  const bluray = /(blu-?ray|bdrip|brrip|\bbd(25|50|66|100)?\b)/i;
  const webdl = /(web-?dl|\bwebdl\b|\bweb\b|amzn|\bnf\b|dsnp|hmax)/i;
  const webrip = /web-?rip/i;
  const hdtv = /(hdtv|pdtv|\btvrip\b)/i;
  const dvd = /\bdvd/i;
  const camRx = /\b(cam|camrip|hdcam|ts|hdts|telesync|tc|hdtc|telecine|scr|screener|dvdscr|bdscr)\b/i;
  const dv = /(\bdv\b|\bdovi\b|dolby[ ._-]?vision)/i;
  const hdr10p = /hdr10(\+|plus)/i;
  const hdr = /\bhdr(10)?\b/i;
  const atmos = /atmos/i;
  const truehd = /true-?hd/i;
  const dts = /\bdts/i;
  const ddp = /(ddp|dd\+|e-?ac-?3)/i;
  // Kotlin: (?<![0-9.])([57])[ .]1(?![0-9])(?!\s?(gb|mb|gib|mib)). No lookbehind here (older Safari): the
  // preceding character is matched instead, which finds the same first match.
  const channels = /(?:^|[^0-9.])([57])[ .]1(?![0-9])(?!\s?(gb|mb|gib|mib))/i;
  const nonAlnum = /[^a-z0-9]+/g;
  /** JSONObject.s(): null when missing, null or blank. */
  const str = (o, k) => { const v = o == null ? null : o[k]; if (v == null) return null; const s = String(v); return s.trim() ? s : null; };

  /** Addons.parse: one stream object from an addon -> StreamSource. */
  function parseStream(addon, o, season, episode) {
    const name = str(o, "name") || addon;
    const title = str(o, "title") || str(o, "description") || "";
    const text = name + " " + title;
    const qm = qualityRx.exec(text);
    let q = qm ? qm[0].toLowerCase() : "Unknown";
    if (q === "2160p" || q === "4k") q = "4K";
    const sm = sizeRx.exec(title);
    let sizeGb = 0;
    if (sm) { const n = parseFloat(sm[1]) || 0; sizeGb = sm[2].toUpperCase() === "MB" ? n / 1024 : n; }
    const url = str(o, "url");
    const cached = name.includes("+]") || name.includes("RD+") || name.includes("⚡") ||
      (url != null && name.includes("RD") && !/download/i.test(name));
    const fi = o.fileIdx;
    const fileIdx = fi == null || fi === "" || !isFinite(+fi) ? null : Math.trunc(+fi);
    return {
      addon, name: name.replace(/\n/g, " "), title, url, infoHash: str(o, "infoHash"), fileIdx,
      quality: q, sizeText: sm ? sm[0] : "", sizeGb, cached,
      season: season == null ? null : season, episode: episode == null ? null : episode,
    };
  }

  /** RdFilter: names with these tags (exact case, October 14, 2026) were often refused, so they rank last. RD also refuses clean names. Plus files it refused here. */
  const RD_TAGS = ["WEB-DL", "WEB.x264", "WEB.H264", "HDTV.x264", "HDTV.XviD"];
  const RD_KEEP_MS = 6 * 3600 * 1000;
  const refused = new Map();
  const rdKey = (s) => s.infoHash ? "h:" + s.infoHash.toLowerCase() + ":" + (s.fileIdx == null ? -1 : s.fileIdx) : s.url ? "u:" + s.url : "n:" + s.addon + "|" + s.name + "|" + s.title;
  const viaRd = (s) => !!s.infoHash || s.name.includes("RD") || /real-debrid/i.test(s.url || "");
  const nameBlocked = (t) => RD_TAGS.some((x) => t.includes(x));
  function markRefused(s) {
    const now = Date.now(); refused.set(rdKey(s), now);
    for (const [k, t] of refused) if (now - t > RD_KEEP_MS) refused.delete(k);
  }
  const wasRefused = (s) => { const t = refused.get(rdKey(s)); return t != null && Date.now() - t <= RD_KEEP_MS; };
  const rdBlocked = (s) => viaRd(s) && (nameBlocked(s.name + "\n" + s.title) || wasRefused(s));

  /** StreamInfo.parse */
  function info(s) {
    const text = s.name + " " + s.title;
    let resolution = "";
    // "1080p.UHD.BluRay" is a 1080p file made from a 4K disc: the pixel count wins over "UHD" (StreamInfo.kt).
    if (res4k.test(text) && !(res1080.test(text) && !pixels4k.test(text))) resolution = "4K";
    else if (res1080.test(text)) resolution = "1080p";
    else if (res720.test(text)) resolution = "720p";
    else if (resSd.test(text)) resolution = "SD";
    else if (s.quality === "4K" || s.quality === "1080p" || s.quality === "720p") resolution = s.quality;
    else if (s.quality === "480p") resolution = "SD";
    const cam = camRx.test(text.replace(/\.ts(?=\s|$)/g, " "));
    let source = "";
    if (remux.test(text)) source = "REMUX";
    else if (webrip.test(text)) source = "WEBRip";
    else if (bluray.test(text)) source = "BluRay";
    else if (webdl.test(text)) source = "WEB-DL";
    else if (hdtv.test(text)) source = "HDTV";
    else if (cam) source = "CAM";
    else if (dvd.test(text)) source = "DVD";
    const hi = resolution === "4K" || resolution === "1080p";
    let stars;
    if (cam) stars = 1;
    else if (source === "REMUX") stars = 5;
    else if (source === "BluRay" && resolution === "4K") stars = 5;
    else if ((source === "BluRay" || source === "WEB-DL") && hi) stars = 4;
    else if ((source === "WEBRip" || source === "HDTV") && resolution === "SD") stars = 2;
    else if (source === "WEBRip" || source === "HDTV") stars = 3;
    else if (source === "BluRay" || source === "WEB-DL") stars = 3;
    else if (hi) stars = 3;
    else if (resolution === "720p" || source === "DVD") stars = 2;
    else stars = 1;
    const hdrList = [];
    if (dv.test(text)) hdrList.push("DV");
    if (hdr10p.test(text)) hdrList.push("HDR10+"); else if (hdr.test(text)) hdrList.push("HDR");
    let codec = null;
    if (atmos.test(text)) codec = "Atmos";
    else if (truehd.test(text)) codec = "TrueHD";
    else if (dts.test(text)) codec = "DTS";
    else if (ddp.test(text)) codec = "DD+";
    const cm = channels.exec(text);
    const ch = cm ? cm[1] + ".1" : null;
    const audio = codec === "Atmos" ? codec : [codec, ch].filter(Boolean).join(" ");
    let sizeLabel;
    if (s.sizeGb >= 1) sizeLabel = s.sizeGb.toFixed(1) + " GB";
    else if (s.sizeGb > 0) sizeLabel = Math.trunc(s.sizeGb * 1024) + " MB";
    else sizeLabel = s.sizeText;
    const notCachedLink = s.url != null && /download/i.test(s.name);
    const hash = s.infoHash ? s.infoHash.toLowerCase() : null;
    const firstLine = s.title.split(/\r\n|\r|\n/).find((l) => l.trim()) || "";
    const fileName = firstLine.toLowerCase().replace(nonAlnum, "");
    let dedupeKey;
    if (hash != null) dedupeKey = "h:" + hash + ":" + (s.fileIdx == null ? -1 : s.fileIdx);
    else if (fileName.length >= 8 && s.sizeGb > 0) dedupeKey = "f:" + fileName + ":" + s.sizeGb.toFixed(1);
    else dedupeKey = "u:" + (s.url != null ? s.url : s.addon + s.name + s.title);
    const resolutionRank = { "4K": 4, "1080p": 3, "720p": 2, SD: 1 }[resolution] || 0;
    return {
      stars, resolution, source, hdr: hdrList, audio, sizeGb: s.sizeGb, sizeLabel, instant: s.cached,
      download: !s.cached && (hash != null || notCachedLink), cam, dedupeKey, resolutionRank, rdBlocked: rdBlocked(s),
    };
  }

  /** StreamInfo.comparator: files RD will likely refuse last, then cached first, then stars, resolution and size (slow connection: 720p/1080p, smaller first). */
  function compare(slow) {
    const b = (x) => (x ? 1 : 0);
    if (slow) {
      const r = (i) => ({ "720p": 3, "1080p": 2 }[i.resolution] || 0);
      const sz = (i) => (i.sizeGb > 0 ? i.sizeGb : Number.MAX_VALUE);
      return (x, y) => (b(x.info.rdBlocked) - b(y.info.rdBlocked)) || (b(y.info.instant) - b(x.info.instant)) || (r(y.info) - r(x.info)) ||
        (sz(x.info) - sz(y.info)) || (y.info.stars - x.info.stars);
    }
    return (x, y) => (b(x.info.rdBlocked) - b(y.info.rdBlocked)) || (b(y.info.instant) - b(x.info.instant)) || (y.info.stars - x.info.stars) ||
      (y.info.resolutionRank - x.info.resolutionRank) || (y.info.sizeGb - x.info.sizeGb);
  }

  /** StreamInfo.ranked: parsed, sorted (stable), de-duplicated (the best copy wins). */
  function ranked(list, slow) {
    const seen = new Set();
    return list.map((s) => ({ source: s, info: info(s) })).sort(compare(!!slow)).filter((r) => {
      if (seen.has(r.info.dedupeKey)) return false;
      seen.add(r.info.dedupeKey); return true;
    });
  }

  /** StreamInfo.arrange: what the list shows, and what it hides (CAM / TS, files over the size limit). */
  function arrange(list, episode, opts) {
    const limit = episode ? opts.maxEpisodeGb : opts.maxMovieGb;
    const visible = [], hidden = [];
    for (const r of ranked(list, opts.slow)) (r.info.cam || (limit > 0 && r.info.sizeGb > limit) ? hidden : visible).push(r);
    return { visible, hidden };
  }

  /** StreamInfo.playOrder: the shown sources, or (if every one is hidden) the hidden ones. */
  function playOrder(list, episode, opts) {
    const a = arrange(list, episode, opts);
    return (a.visible.length ? a.visible : a.hidden).map((r) => r.source);
  }

  /** RealDebrid.chooseFile: fileIdx (Stremio counts from 0, RD from 1), then SxxEyy / 1x05, then the largest video. */
  const videoExt = /\.(mkv|mp4|avi|m4v|mov|webm|ts)$/i;
  function chooseFile(files, fileIdx, season, episode) {
    const isVideo = (f) => videoExt.test(String(f.path || ""));
    const bytes = (f) => +f.bytes || 0;
    const biggest = (arr) => arr.reduce((a, f) => (a == null || bytes(f) > bytes(a) ? f : a), null);
    if (fileIdx != null) {
      const byId = files.find((f) => +f.id === fileIdx + 1);
      if (byId && isVideo(byId)) return byId;
      const byPos = files[fileIdx];
      if (byPos && isVideo(byPos)) return byPos;
    }
    const videos = files.filter(isVideo);
    if (season > 0 && episode > 0) {
      // Kotlin: (s0*S[ ._-]?e0*E(?!\d))|((?<!\d)0*Sx0*E(?!\d)), without the lookbehind.
      const rx = new RegExp(`(s0*${season}[ ._-]?e0*${episode}(?!\\d))|((?:^|\\D)0*${season}x0*${episode}(?!\\d))`, "i");
      const base = (f) => String(f.path || "").split("/").pop();
      const a = biggest(videos.filter((f) => rx.test(base(f))));
      if (a) return a;
      const b = biggest(videos.filter((f) => rx.test(String(f.path || ""))));
      if (b) return b;
    }
    return biggest(videos);
  }

  /** RealDebrid.linkFor: RD gives one link per selected file, in file order. */
  function linkFor(info, chosen) {
    const links = info.links || [];
    if (!links.length) return null;
    const selected = (info.files || []).filter((f) => +f.selected === 1).sort((a, b) => a.id - b.id);
    const i = chosen == null ? 0 : selected.findIndex((f) => +f.id === +chosen.id);
    if (i < 0 || i >= links.length) return null;
    return links[i];
  }

  return { parseStream, info, ranked, arrange, playOrder, chooseFile, linkFor, markRefused, wasRefused, nameBlocked };
})();
// <<< StreamInfo port

const siOpts = () => {
  const i = S.init || {};
  return { slow: !!i.slow_connection, maxMovieGb: i.max_movie_gb == null ? 40 : +i.max_movie_gb, maxEpisodeGb: i.max_episode_gb == null ? 12 : +i.max_episode_gb };
};
// Addons: the TV's list, else the last one any TV sent (kept on this device, so a reinstalled or new TV with none yet
// doesn't leave the phone empty), plus addons added on this device in Settings.
const ADDON_BAK = "mcdtv_web_addons_bak", ADDON_MINE = "mcdtv_web_addons_mine";
const okUrl = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
const myAddons = () => (readJSON(ADDON_MINE) || []).filter(okUrl);
function addonUrls() {
  const tv = ((S.init && S.init.addon_urls) || []).filter(okUrl);
  const base = tv.length ? tv : (readJSON(ADDON_BAK) || []).filter(okUrl);
  return [...new Set(base.concat(myAddons()))];
}
function addonPanelHTML() {
  const tv = ((S.init && S.init.addon_urls) || []).filter(okUrl), bak = (readJSON(ADDON_BAK) || []).filter(okUrl), mine = myAddons();
  const from = tv.length ? `${tv.length} from your TV` : bak.length ? `${bak.length} saved from your TV earlier` : "none from your TV yet";
  const host = (u) => { try { return new URL(u).host; } catch { return u.slice(0, 40); } };
  return `<p class="muted">Play here uses ${from}${mine.length ? `, plus ${mine.length} added here` : ""}. Addons for every device go on the Control page. To add one only here, use its manifest link (the https link that ends in manifest.json).</p>
    ${mine.map((u, i) => `<div class="rowf" style="margin-top:8px"><span>${esc(host(u))}</span><button class="btn small" data-act="addondel" data-i="${i}">Remove</button></div>`).join("")}
    <div style="margin-top:10px">${replaceBox("Add an addon", `<input id="addonIn" type="url" placeholder="https://…/manifest.json" autocomplete="off" aria-label="Addon manifest link"><button class="btn small primary" data-act="addonadd">Add</button>`)}</div>`;
}
// Which app opens files a browser can't play (MKV, DTS and Dolby audio; IPTV channels): "vlc", "infuse", "iina" or "ask".
// Default: IINA on a Mac (free, plays everything, opens links from web pages), VLC on iPhone and iPad.
const EXT_KEY = "mcdtv_web_extplayer";
const isMac = (() => { try { return /Mac/.test(navigator.platform) && !(navigator.maxTouchPoints > 1); } catch { return false; } })();
const extPref = () => {
  const v = LS.get(EXT_KEY);
  if (v === "ask") return v;
  if (isMac) return "iina"; // VLC and Infuse links only open their iPhone apps
  return v === "infuse" ? v : "vlc"; // Infuse (Pro for Dolby / DTS files) only when picked
};
const EXT_NAME = { vlc: "VLC", infuse: "Infuse", iina: "IINA" };
// iPhone and iPad: a plain http video cannot play inside this https page, but its own address opens in Apple's player on
// top of Jarvis, and its X comes back to this page as it was (tried in the iPhone simulator, December 25, 2026).
// Apple's player takes HLS and MP4, not MKV or a bare .ts. HERE_KEY "1": that is what a tap does; else VLC opens.
const isPhoneApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const HERE_KEY = "mcdtv_web_here";
const hereOn = () => isPhoneApple && LS.get(HERE_KEY) === "1";
/** The address Apple's player can open, or "" when it can't play this one. */
function hereUrl(u) {
  const live = String(u).replace(/(\/live\/[^/]+\/[^/]+\/[^/.]+)(?:\.ts)?(\?.*)?$/i, "$1.m3u8$2");
  return isPhoneApple && /^https?:/i.test(live) && /\.(m3u8|mp4|m4v|mov)(\?.*)?$/i.test(live) ? live : "";
}
// Many IPTV providers only answer player apps they know. IINA (mpv) identifies itself as VLC for live channels:
// IINA's link format passes mpv options with an "mpv_" prefix.
const LIVE_UA = "VLC/3.0.21 LibVLC/3.0.21";
const extUrl = (app, direct) => app === "infuse" ? "infuse://x-callback-url/play?url=" + encodeURIComponent(direct)
  : app === "iina" ? "iina://weblink?url=" + encodeURIComponent(direct)
  : "vlc-x-callback://x-callback-url/stream?url=" + encodeURIComponent(direct);
function extPrefSelect(id) {
  const o = (isMac ? [["iina", "Open in IINA automatically"]] : [["vlc", "Open in VLC automatically"], ["infuse", "Open in Infuse automatically"]])
    .concat([["ask", "Ask me each time"]]);
  return `<select id="${id}" data-extpref aria-label="Player app">${o.map(([v, t]) => `<option value="${v}"${extPref() === v ? " selected" : ""}>${t}</option>`).join("")}</select>`;
}
document.addEventListener("change", (e) => {
  const sel = e.target.closest && e.target.closest("[data-extpref]");
  if (!sel) return;
  LS.set(EXT_KEY, sel.value);
  $$("[data-extpref]").forEach((x) => { x.value = sel.value; });
  toast(sel.value === "ask" ? "Jarvis will ask each time" : "Files open in " + EXT_NAME[sel.value] + " automatically", "ok");
});
document.addEventListener("change", (e) => {
  const sel = e.target.closest && e.target.closest("[data-quality]");
  if (!sel) return;
  LS.set(QUALITY_KEY, sel.value);
  toast("Quality: " + QUALITY_NAME[qualityMode()], "ok");
});
// Settings > Profile > Profile photos: the picked file becomes the profile's photo.
document.addEventListener("change", async (e) => {
  const inp = e.target;
  if (!inp || inp.id !== "photoIn" || !inp.files || !inp.files[0]) return;
  const pid = inp.dataset.pid; if (!PIDS.includes(pid)) return;
  try {
    await PH.set(pid, inp.files[0]);
    toast(S.link ? "Photo saved for " + profileName(pid) + ". Sending it to your TV." : "Photo saved for " + profileName(pid) + " on this device.", "ok");
  } catch (err) {
    toast(String(err && err.message) === "storage" ? "This device is out of space for photos." : "Jarvis could not read that photo. Try another one.", "warn");
  }
  updateProfileUI(); renderSettings($("#view"));
});
function backupAddons() {
  const tv = ((S.init && S.init.addon_urls) || []).filter(okUrl);
  if (tv.length) LS.set(ADDON_BAK, JSON.stringify(tv));
}
const addonBase = (m) => m.replace(/\/manifest\.json$/, "");

/** fetch with a time limit; the body is read inside the limit too. */
async function fetchJSON(url, ms, opts) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { ...(opts || {}), signal: ac.signal });
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}

// ---------- addons ----------
const addonNames = new Map(Object.entries(readJSON("mcdtv_web_addon_names") || {}));
async function addonName(m) {
  if (addonNames.has(m)) return addonNames.get(m);
  let n = "";
  try { n = String((await fetchJSON(m, 10000)).name || "").trim(); } catch {}
  if (!n) { try { n = new URL(m).hostname.replace(/^www\./, ""); } catch { n = "Addon"; } }
  addonNames.set(m, n);
  LS.set("mcdtv_web_addon_names", JSON.stringify(Object.fromEntries(Array.from(addonNames).slice(-40))));
  return n;
}
/**
 * Addons.streams: every addon at once, 10 s each; failures are skipped. Plus the copies in your IPTV provider's
 * library (by TMDB id [tmdbId]), listed first: they need no Real-Debrid.
 */
async function fetchStreams(type, imdb, season, episode, tmdbId) {
  const stremioType = type === "tv" ? "series" : "movie";
  const id = type === "tv" ? `${imdb}:${season}:${episode}` : imdb;
  const ck = stremioType + "/" + id + "|" + (tmdbId || "") + "|" + (IV.has() ? "iv" : "") + "|" + addonUrls().join("|");
  const c = S.streamCache.get(ck);
  if (c && Date.now() - c.at < 5 * 60000) return c.list;
  S.addonReport = {};
  const ivP = IV.sources(type, tmdbId, season, episode, siOpts().slow).catch(() => []);
  const per = !imdb ? [] : await Promise.all(addonUrls().map(async (m) => {
    const [name, data] = await Promise.all([addonName(m), fetchJSON(`${addonBase(m)}/stream/${stremioType}/${id}.json`, 10000).catch((e) => ({ failed: e && e.status ? "HTTP " + e.status : "no answer" }))]);
    S.addonReport = S.addonReport || {}; S.addonReport[name] = data && data.failed ? data.failed : "ok";
    const arr = data && Array.isArray(data.streams) ? data.streams : [];
    return arr.filter((o) => o && typeof o === "object")
      .map((o) => SI.parseStream(name, o, type === "tv" ? season : null, type === "tv" ? episode : null));
  }));
  const list = [].concat(await ivP, ...per);
  S.streamCache.set(ck, { at: Date.now(), list });
  if (S.streamCache.size > 20) S.streamCache.delete(S.streamCache.keys().next().value);
  return list;
}

// ---------- Real-Debrid (your own account) ----------
// Browsers can't call Real-Debrid's API directly: it sends no CORS headers, so every reply is blocked.
// Two ways round that, tried in order:
//  1. This device signed in to RD (Settings > Real-Debrid on this device): calls go through the Jarvis RD
//     relay (rd-proxy/, a Netlify function that only adds CORS headers). No TV needed.
//  2. Otherwise the linked TV makes the RD calls ("rd_resolve" on the relay) and sends back playable links.
const RD_PROXY = JARVIS_RELAY + "/rd/";
const RD_CLIENT = "X245A4XAIBGVM"; // Real-Debrid's published client id for open-source apps (device sign-in)
const RD_GRANT = "http://oauth.net/grant_type/device/1.0";
const RDC_KEY = "mcdtv_web_rdc"; // {id, secret, t, r, exp}: this device's own RD sign-in (this browser only)
const NO_RD = "Connect Real-Debrid first: Settings > Real-Debrid.";
const TV_OFF = "Your TV is off or not answering. To play without the TV, sign in to Real-Debrid on this device: Settings > Real-Debrid.";
const TV_SLOW = "Your TV took too long to get this stream. Try again, or sign in to Real-Debrid on this device (Settings > Real-Debrid) to play without the TV.";
/** A fatal error that offers the Real-Debrid on this device path (the Sources page adds a Settings button). */
function tvOff(msg) { const e = fatal(msg); e.tvOff = true; return e; }
const RECONNECT = "Real-Debrid signed this device out. Connect it again in Settings > Real-Debrid.";
function fatal(msg) { const e = new Error(msg); e.fatal = true; return e; }
let rdc = readJSON(RDC_KEY);
// Optional: your personal API token (real-debrid.com/apitoken), pasted in Settings. RD lets it use the streaming
// feature (iPhone-ready versions), which the device sign-in that open-source apps use is refused ("not_allowed_method").
const RDT_KEY = "mcdtv_web_rdt";
const rdToken = () => LS.get(RDT_KEY) || "";
const rdHere = () => !!rdToken() || !!(rdc && rdc.r && rdc.id && rdc.secret);
function saveRdc(o) { rdc = o; if (o) LS.set(RDC_KEY, JSON.stringify(o)); else LS.del(RDC_KEY); }
const rdViaTv = () => !!(S.init && S.init.rd_connected && S.link);
const rdAvailable = () => rdHere() || rdViaTv();

/**
 * One budget for every RD call on this page (phones, TVs and this page share one RD account): at most one call
 * every 250 ms and 120 calls a minute. Over budget, calls wait their turn. After a 429 (error 34) every call waits
 * out the pause: Retry-After when RD sends it, else 5 s, 15 s, then 30 s.
 */
const RDQ = { gap: 250, perMin: 120, last: 0, times: [], pauseUntil: 0, strikes: 0, chain: Promise.resolve() };
function rdSlot() {
  const turn = RDQ.chain.then(async () => {
    for (;;) {
      const now = Date.now();
      while (RDQ.times.length && now - RDQ.times[0] >= 60000) RDQ.times.shift();
      const wait = Math.max(RDQ.pauseUntil - now, RDQ.last + RDQ.gap - now, RDQ.times.length >= RDQ.perMin ? RDQ.times[0] + 60000 - now : 0);
      if (wait <= 0) break;
      await sleep(wait);
    }
    RDQ.last = Date.now(); RDQ.times.push(RDQ.last);
  });
  RDQ.chain = turn.catch(() => {});
  return turn;
}
const rdIsBusy = (res) => res.status === 429 || !!(res.o && (res.o.error_code === 34 || res.o.error === "too_many_requests"));
function rdNoteBusy(r) {
  const ra = r && r.headers ? r.headers.get("Retry-After") : null;
  let ms = ra != null && /^\d+$/.test(ra.trim()) ? +ra * 1000 : ra ? Date.parse(ra) - Date.now() : NaN;
  if (!(ms > 0)) ms = [5000, 15000, 30000][Math.min(RDQ.strikes, 2)];
  RDQ.strikes++;
  RDQ.pauseUntil = Math.max(RDQ.pauseUntil, Date.now() + Math.min(ms, 300000));
}
async function rdFetch(method, path, fields, auth) {
  await rdSlot();
  if (/\/torrents\/addMagnet$/.test(path)) rdStampAdd();
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await fetch(RD_PROXY + path, {
      method, signal: ac.signal, headers: auth ? { Authorization: "Bearer " + auth } : undefined,
      body: fields ? new URLSearchParams(fields) : undefined,
    });
    const txt = await r.text();
    let o = null; try { o = txt ? JSON.parse(txt) : null; } catch {}
    const res = { status: r.status, ok: r.ok, o };
    if (rdIsBusy(res)) rdNoteBusy(r); else RDQ.strikes = 0;
    return res;
  } catch {
    throw fatal("Couldn't reach Real-Debrid. Check your internet, or use Play on TV.");
  } finally { clearTimeout(timer); }
}
const RD_BLOCKED = "Real-Debrid refused this source (error 35). Try another source.";
const RD_BUSY = "Real-Debrid is busy. Wait a moment and try again.";
const RD_ADD_NOTE = "Real-Debrid allows one new source every 25 seconds.";
/** RD said "too many requests": stop here (Play best source must not try the next one), the pause is already set. */
function rdBusy() { const e = fatal(RD_BUSY); e.busy = true; return e; }
/** A readable error for a failed RD call. "infringing_file" (error 35): RD refused the torrent at addMagnet, clean names too. */
function rdError(res) {
  const code = String((res.o && res.o.error) || "");
  if (rdIsBusy(res)) return rdBusy();
  if (code === "infringing_file" || (res.o && res.o.error_code === 35)) { const e = new Error(RD_BLOCKED); e.blocked = true; return e; }
  return new Error("Real-Debrid: " + (code || "error " + res.status).replace(/_/g, " "));
}
let rdRefreshing = null;
/** New access token from the refresh token (one at a time). A refused refresh signs this device out. */
function rdRefresh() {
  if (!rdRefreshing) rdRefreshing = (async () => {
    const res = await rdFetch("POST", "oauth/v2/token", { client_id: rdc.id, client_secret: rdc.secret, code: rdc.r, grant_type: RD_GRANT });
    if (rdIsBusy(res)) throw rdBusy();
    if (res.status === 400 || res.status === 401 || res.status === 403) { saveRdc(null); throw fatal(RECONNECT); }
    if (!res.ok || !res.o || !res.o.access_token) throw fatal("Real-Debrid sign-in failed (" + res.status + "). Try again.");
    saveRdc({ ...rdc, t: res.o.access_token, r: res.o.refresh_token || rdc.r, exp: Date.now() + (+res.o.expires_in || 3600) * 1000 - 60000 });
  })().finally(() => { rdRefreshing = null; });
  return rdRefreshing;
}
/** One RD API call (path under rest/1.0/) with this device's sign-in. A 401 refreshes once and retries. */
async function rdCall(method, path, fields, retried) {
  if (!rdHere()) throw fatal(NO_RD);
  if (rdToken()) {
    const res = await rdFetch(method, "rest/1.0" + path, fields, rdToken());
    if (res.status === 401) throw fatal("Real-Debrid refused your API token. Replace it in Settings > Real-Debrid.");
    if (!res.ok) throw rdError(res);
    stampOk("rdt");
    return res.o;
  }
  if (!rdc.t || Date.now() > (rdc.exp || 0)) await rdRefresh();
  const res = await rdFetch(method, "rest/1.0" + path, fields, rdc.t);
  if (res.status === 401 && !retried) { await rdRefresh(); return rdCall(method, path, fields, true); }
  if (res.status === 401) throw fatal(RECONNECT);
  if (!res.ok) throw rdError(res);
  stampOk("rdc");
  return res.o; // null for 204 (no content)
}

// Device sign-in, like the TV: show a code, the user enters it at real-debrid.com/device.
const RDL = { code: null, user: "", url: "", until: 0, timer: 0 };
async function rdLoginStart() {
  const res = await rdFetch("GET", "oauth/v2/device/code?client_id=" + RD_CLIENT + "&new_credentials=yes");
  if (!res.ok || !res.o || !res.o.device_code) throw new Error("Real-Debrid didn't answer. Try again.");
  clearTimeout(RDL.timer);
  Object.assign(RDL, { code: res.o.device_code, user: res.o.user_code, url: res.o.direct_verification_url || res.o.verification_url || "https://real-debrid.com/device",
    until: Date.now() + (+res.o.expires_in || 600) * 1000 });
  const every = Math.min(60, Math.max(2, +res.o.interval || 5)) * 1000;
  // Sign-in phases (STATE-MACHINES.md, "Web Real-Debrid sign-in"): Idle (code null), Waiting(code), Connected.
  // Each poll belongs to one code: after Cancel, expiry or a new sign-in, an answer still in flight is dropped,
  // never saved, and never re-arms the timer (two poll loops used to run on the new code).
  const mine = RDL.code;
  const poll = async () => {
    if (!RDL.code || RDL.code !== mine) return;
    if (Date.now() > RDL.until) { RDL.code = null; rdLoginUi(); return; }
    try {
      const c = await rdFetch("GET", "oauth/v2/device/credentials?client_id=" + RD_CLIENT + "&code=" + encodeURIComponent(mine));
      if (RDL.code !== mine) return;
      if (c.ok && c.o && c.o.client_id && c.o.client_secret) {
        const tk = await rdFetch("POST", "oauth/v2/token", { client_id: c.o.client_id, client_secret: c.o.client_secret, code: mine, grant_type: RD_GRANT });
        if (RDL.code !== mine) return;
        if (tk.ok && tk.o && tk.o.access_token) {
          saveRdc({ id: c.o.client_id, secret: c.o.client_secret, t: tk.o.access_token, r: tk.o.refresh_token, exp: Date.now() + (+tk.o.expires_in || 3600) * 1000 - 60000 });
          RDL.code = null; rdLoginUi(); toast("Real-Debrid connected on this device", "ok");
          return;
        }
      }
    } catch {}
    if (RDL.code === mine) RDL.timer = setTimeout(poll, every);
  };
  RDL.timer = setTimeout(poll, every);
  rdLoginUi();
}
/**
 * Real-Debrid status and actions (Settings > Real-Debrid, and the welcome page). Status first: what already works
 * (the TV's sign-in, this device's sign-in, the API token) shows as Connected or Set with when it last worked. A box
 * for a token opens only after "Add token" or "Replace token"; a saved token is never shown or asked for again.
 */
function rdPanelHTML() {
  const signedIn = !!(rdc && rdc.r && rdc.id && rdc.secret);
  const tv = S.init && S.init.rd_connected;
  return `<section class="sgroup"><h2>Status</h2>
      ${kv("Your TV", tv ? pill(true, "Connected") : S.link ? pill(false, "Not connected") : `<span class="muted">No TV linked</span>`)}
      ${kv("This device", signedIn ? pill(true, "Signed in") : RDL.code ? `<span class="pill">Waiting for approval</span>` : `<span class="muted">Not signed in</span>`)}
      ${signedIn && verifiedAt("rdc") ? kv("", esc(verifiedText("rdc"))) : ""}
      ${kv("API token", rdToken() ? pill(true, "Set") : `<span class="muted">Not set</span>`)}
      ${rdToken() && verifiedAt("rdt") ? kv("", esc(verifiedText("rdt"))) : ""}
      <p class="muted">${rdHere() ? "Play here works on this device without the TV." : tv ? "Play here asks your TV for the links, so the TV needs to be on. Sign in here to play without it." : "Sign in once so Play here works on this device."}</p>
      ${rdHere() ? `<div class="rowf"><button class="btn small" data-act="rdverify" id="rdVerify">Check it works</button></div>` : ""}
    </section>
    ${signedIn ? "" : `<section class="sgroup"><h2>Sign in on this device</h2>${RDL.code
      ? `<p>On any device, open <a href="${esc(RDL.url)}" target="_blank" rel="noopener">real-debrid.com/device</a> and enter this code:</p>
        <p style="font-size:30px;font-weight:700;letter-spacing:4px;margin:8px 0">${esc(RDL.user)}</p><p class="muted">Waiting for you to approve it…</p>
        <div class="rowf"><button class="btn small" data-act="rdcancel">Cancel</button></div>`
      : `<p class="muted">Use your own Real-Debrid account. You approve it with a code. No password is typed here.</p>
        <div class="rowf"><button class="btn small primary" data-act="rdlogin">Connect Real-Debrid</button></div>`}</section>`}
    <section class="sgroup"><h2>Play inside Jarvis on iPhone</h2>
      <p class="muted">Optional. Real-Debrid only gives its iPhone-ready versions to your personal API token, from
      <a href="https://real-debrid.com/apitoken" target="_blank" rel="noopener">real-debrid.com/apitoken</a>. It stays on this device. Without it, Jarvis opens MKV files in VLC.</p>
      ${replaceBox(rdToken() ? "Replace token" : "Add token", `<input id="rdtIn" type="password" placeholder="Paste API token" autocomplete="off" aria-label="Real-Debrid API token"><button class="btn small primary" data-act="rdtsave">Save</button>`)}
    </section>
    ${signedIn || rdToken() ? `<section class="sgroup danger"><h2>Sign out</h2><p class="muted">Only this device signs out. Your TV keeps its own Real-Debrid sign-in.</p>
      <div class="rowf">${signedIn ? `<button class="btn small danger" data-act="rdout">Disconnect this device</button>` : ""}${rdToken() ? `<button class="btn small danger" data-act="rdtclear">Remove API token</button>` : ""}</div></section>` : ""}`;
}
function rdLoginUi() { const p = $("#rdPanel"); if (p) p.innerHTML = rdPanelHTML(); }

/**
 * The TV resolves source [s] for this page: {direct, rdId, mime, filename, tc}. A TV that is off fails in a few
 * seconds (tvAlive). A TV that is on gets 45 s, since adding a torrent to Real-Debrid can take a while.
 */
async function tvResolve(s, season, episode) {
  if (!S.link || !S.key || !(await tvAlive())) throw tvOff(TV_OFF);
  const req = newReq();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { resWait.delete(req); reject(tvOff(TV_SLOW)); }, 45000);
    resWait.set(req, (m) => {
      clearTimeout(t); resWait.delete(req);
      // The TV hit RD's "too many requests" (error 34): stop, like this page does, instead of asking again.
      if (m.error && /too many requests|too_many_requests|error 34|\b429\b|Real-Debrid is busy/i.test(m.error)) { reject(rdBusy()); return; }
      if (m.error || !m.direct) { reject(new Error(m.error || "The TV could not get this stream.")); return; }
      resolve({ direct: m.direct, rdId: m.rd_id || null, mime: m.mime || "", filename: m.filename || "",
        tc: m.transcode && typeof m.transcode === "object" ? m.transcode : null });
    });
    const cmd = { cmd: "rd_resolve", req, ts: Date.now() };
    if (s.url) cmd.url = s.url;
    if (s.infoHash) cmd.infoHash = s.infoHash;
    if (s.fileIdx != null) cmd.fileIdx = s.fileIdx;
    if (season != null) cmd.season = season;
    if (episode != null) cmd.episode = episode;
    relaySend(cmd).catch(() => { clearTimeout(t); resWait.delete(req); reject(fatal("Couldn't reach the relay. Check your internet.")); });
  });
}

// ---- this device's own RD calls (mirror RealDebrid.kt) ----
/**
 * RD throttles new torrents: an addMagnet sent within about 25 s of the last one gets 451 error 35 even for a
 * file it allows (measured October 17, 2026). So every add waits for a 25 s gap. The last add time is kept in
 * this browser, so a reload keeps the gap. A refusal counts as real only when the add went out with the full gap.
 */
const RD_ADD_KEY = "mcdtv_web_rd_last_add", RD_ADD_SAFE = 25000;
const RDADD = { last: 0, chain: Promise.resolve() };
const rdAddGap = () => (typeof window.__rdAddGap === "number" ? window.__rdAddGap : RD_ADD_SAFE); // tests shorten it
function rdLastAdd() { let t = 0; try { t = +localStorage.getItem(RD_ADD_KEY) || 0; } catch {} return Math.max(t, RDADD.last); }
/** Called by rdFetch the moment an add goes out (after the call limiter), so the gap is measured between sends. */
function rdStampAdd() { RDADD.last = Date.now(); try { localStorage.setItem(RD_ADD_KEY, String(RDADD.last)); } catch {} }
/**
 * Waits for the add gap, then runs [send] (the addMagnet call); one add at a time. [o.onWait] is told while it
 * waits; [o.alive] false stops the wait. A 451 / error 35 from [send] gets fullGap: false when it went out too soon.
 */
function rdAddGate(o, send) {
  o = o || {};
  const turn = RDADD.chain.then(async () => {
    let told = false;
    for (;;) {
      if (o.alive && !o.alive()) { const e = new Error("Stopped"); e.cancelled = true; throw e; }
      const wait = rdLastAdd() + rdAddGap() - Date.now();
      if (wait <= 0) break;
      if (!told && o.onWait) { told = true; try { o.onWait(wait); } catch {} }
      await sleep(Math.min(wait, 250));
    }
    const prev = rdLastAdd();
    const full = () => !prev || RDADD.last - prev >= RD_ADD_SAFE;
    try { return await send(); } catch (e) { if (e.blocked) e.fullGap = full(); throw e; }
  });
  RDADD.chain = turn.catch(() => {});
  return turn;
}
/** /torrents/info, at most once every 2 s for the same torrent. */
const rdInfoAt = new Map();
async function rdInfo(id) {
  const wait = (rdInfoAt.get(id) || 0) + 2000 - Date.now();
  if (wait > 0) await sleep(wait);
  rdInfoAt.set(id, Date.now());
  if (rdInfoAt.size > 50) rdInfoAt.delete(rdInfoAt.keys().next().value);
  const info = await rdCall("GET", "/torrents/info/" + encodeURIComponent(id));
  if (info && info.status) rdListEdit(id, (x) => { x.status = info.status; x.progress = info.progress; });
  return info;
}
/** Your RD torrents (first page), kept 60 s and updated here on add and delete, so each try doesn't list them again. */
const RDLIST = { at: 0, list: null, user: "" };
async function rdList() {
  const user = rdToken() ? "t" : (rdc && rdc.id) || "";
  if (RDLIST.list && RDLIST.user === user && Date.now() - RDLIST.at < 60000) return RDLIST.list;
  const list = await rdCall("GET", "/torrents?limit=100&page=1");
  Object.assign(RDLIST, { at: Date.now(), list: Array.isArray(list) ? list : [], user });
  return RDLIST.list;
}
function rdListEdit(id, fn) {
  if (!RDLIST.list) return;
  const i = RDLIST.list.findIndex((x) => x.id === id);
  if (i < 0) return;
  if (fn) fn(RDLIST.list[i]); else RDLIST.list.splice(i, 1);
}
async function rdUnrestrict(link) {
  const o = await rdCall("POST", "/unrestrict/link", { link });
  if (!o || !o.download) throw new Error("Real-Debrid gave no link for this source.");
  let tc = null;
  if (o.id && o.streamable !== 0) { try { tc = await rdCall("GET", "/streaming/transcode/" + encodeURIComponent(o.id)); } catch {} }
  return { direct: o.download, rdId: o.id || null, mime: o.mimeType || "", filename: o.filename || "", tc };
}
const notCached = (p) => new Error(`Not cached on Real-Debrid yet (${Math.round(+p || 0)}%). Pick a ⚡ Instant source.`);
/** RealDebrid.resolveHash: reuse the torrent if it is in your account, else add it, pick the file. Returns the RD link. */
async function rdResolveHash(infoHash, fileIdx, season, episode, o) {
  const hash = String(infoHash).trim().toLowerCase();
  const FAILED = ["magnet_error", "error", "virus", "dead"], BUSY = ["queued", "downloading", "compressing", "uploading"];
  let reuseId = null, existing = null;
  try {
    existing = (await rdList()).find((x) => String(x.hash || "").toLowerCase() === hash) || null;
  } catch (e) { if (e.fatal) throw e; } // listing failed: just add the magnet
  if (existing) {
    const st = existing.status;
    if (st === "downloaded") {
      let info = null;
      try { info = await rdInfo(existing.id); } catch (e) { if (e.fatal) throw e; rdListEdit(existing.id); } // gone since the listing
      const link = info && SI.linkFor(info, SI.chooseFile(info.files || [], fileIdx, season, episode));
      if (link) return link; // else the file we want was not selected in that copy: add a fresh one
    } else if (BUSY.includes(st)) throw notCached(existing.progress);
    else if (st === "waiting_files_selection" || st === "magnet_conversion") reuseId = existing.id;
  }
  const owned = reuseId == null;
  let id = reuseId;
  if (!id) {
    // A refusal after a short gap may be RD's add throttle, not a blocked file: rdAddGate marks which.
    id = (await rdAddGate(o, () => rdCall("POST", "/torrents/addMagnet", { magnet: "magnet:?xt=urn:btih:" + hash }))).id;
    if (RDLIST.list) RDLIST.list.unshift({ id, hash, status: "magnet_conversion", progress: 0 });
  }
  try {
    let info = await rdInfo(id);
    for (const t0 = Date.now(); info.status === "magnet_conversion" && Date.now() - t0 < 10000;) info = await rdInfo(id);
    let status = info.status;
    if (status === "magnet_conversion") throw new Error("Real-Debrid is still reading this torrent. Pick another source.");
    if (FAILED.includes(status)) throw new Error("Real-Debrid: " + status.replace(/_/g, " "));
    const chosen = SI.chooseFile(info.files || [], fileIdx, season, episode);
    if (status === "waiting_files_selection") {
      await rdCall("POST", "/torrents/selectFiles/" + encodeURIComponent(id), { files: chosen ? String(chosen.id) : "all" });
    }
    for (let i = 0; i < 8; i++) {
      info = await rdInfo(id);
      status = info.status;
      if (status === "downloaded") {
        const link = SI.linkFor(info, chosen) || (info.links || [])[0];
        if (link) return link;
      }
      if (FAILED.includes(status)) throw new Error("Real-Debrid: " + status.replace(/_/g, " "));
    }
    throw notCached(info.progress);
  } catch (e) {
    // Not playable here: remove what we added so your RD cloud stays clean.
    if (owned) { rdListEdit(id); rdCall("DELETE", "/torrents/delete/" + encodeURIComponent(id)).catch(() => {}); }
    throw e;
  }
}

/**
 * Debrid addon links (Torrentio and others) hide the torrent behind the addon's own resolve URL, for example
 * /resolve/realdebrid/<key>/<infoHash>/<name>/<fileIdx>/<file>. With the hash this device asks RD itself,
 * which also gets RD's iPhone-friendly versions. Returns {hash, fileIdx} or null.
 */
function hashFromUrl(url) {
  let parts;
  try { parts = new URL(url).pathname.split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); } catch { return null; }
  const at = parts.findIndex((x) => /^[a-f0-9]{40}$/i.test(x));
  if (at < 0) return null;
  let fileIdx = null;
  for (const x of parts.slice(at + 1, at + 4)) if (/^\d{1,4}$/.test(x)) { fileIdx = +x; break; }
  return { hash: parts[at].toLowerCase(), fileIdx };
}

/** Resolver.resolve for the browser: {direct, rdId, mime, filename, tc}. */
async function resolveHere(s, meta, o) {
  const tv = meta.type === "tv" && meta.season > 0 && meta.episode > 0;
  const season = s.season != null ? s.season : tv ? meta.season : null;
  const episode = s.episode != null ? s.episode : tv ? meta.episode : null;
  if (s.url) {
    if (rdHere()) {
      const h = hashFromUrl(s.url);
      if (h) return rdUnrestrict(await rdResolveHash(h.hash, s.fileIdx != null ? s.fileIdx : h.fileIdx, season, episode, o));
      // Other links: RD unrestricts many hoster links itself, which also gives browser-friendly versions.
      try { return await rdUnrestrict(s.url); } catch (e) { if (e.message === RECONNECT || e.busy) throw e; }
      return { direct: s.url };
    }
    if (rdViaTv()) { try { return await tvResolve(s, season, episode); } catch (e) { if (e.fatal && !e.busy) return { direct: s.url }; throw e; } }
    return { direct: s.url };
  }
  if (s.infoHash) {
    if (rdHere()) return rdUnrestrict(await rdResolveHash(s.infoHash, s.fileIdx, season, episode, o));
    if (S.link && !(S.init && S.init.rd_connected === false)) return tvResolve(s, season, episode);
    throw fatal(NO_RD);
  }
  throw new Error("This source has no playable link");
}

function hlsCapable() {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let can = "";
  try { can = document.createElement("video").canPlayType("application/vnd.apple.mpegurl"); } catch {}
  return ios || !!can;
}
/**
 * What the player tries, in order. iPhone, iPad and Safari: RD's HLS transcode. Others: RD's MP4 transcode
 * (an .mp4 file plays as is first, so it can seek), then WebM. The direct file is always the last resort.
 */
async function playCandidates(res) {
  const tc = res.tc || null; // RD's browser-friendly versions (fetched with the link)
  const full = (k) => { const x = tc && tc[k]; if (!x) return ""; if (typeof x === "string") return x; return x.full || Object.values(x).find((u) => typeof u === "string") || ""; };
  const hls = hlsCapable();
  const isMp4 = /mp4|quicktime/i.test(res.mime || "") || /\.(mp4|m4v|mov)$/i.test(res.filename || "");
  const out = [];
  const add = (url, kind) => { if (url && !out.some((c) => c.url === url)) out.push({ url, kind }); };
  if (hls && full("apple")) add(full("apple"), "hls");
  if (!hls && isMp4) add(res.direct, "direct");
  add(full("liveMP4"), "mp4");
  if (!hls) add(full("h264WebM"), "webm");
  // Browsers play MP4 and MOV files. MKV (and DTS or Dolby audio) spins or plays silent: a player app takes those.
  if (isMp4) add(res.direct, "direct");
  return out; // empty: nothing this browser can play (go() offers VLC and Infuse instead)
}

// ---------- resume positions (this browser) ----------
/** The longest length saved for this exact title or episode, here or by another device (0: none). */
function savedDurFor(m) {
  const cl = RC.peekFor(m.type, m.id), sp = getPos(m);
  const c = cl && (m.type !== "tv" || (cl.season === +m.season && cl.episode === +m.episode)) ? +cl.dur || 0 : 0;
  return Math.max(c, (sp && +sp.d) || 0);
}
/** The file's own length from Real-Debrid (streaming/mediaInfos), in ms; 0 when unknown. One call, 5 s at most. */
async function rdLength(res) {
  if (!res || !res.rdId || !rdHere()) return 0;
  try {
    const o = await Promise.race([rdCall("GET", "/streaming/mediaInfos/" + encodeURIComponent(res.rdId)), sleep(5000).then(() => null)]);
    return o && +o.duration > 0 ? Math.round(+o.duration * 1000) : 0;
  } catch { return 0; }
}
const posBase = (m) => m.type + ":" + m.id + (m.type === "tv" ? ":" + m.season + ":" + m.episode : "");
const posKey = (m) => (S.profile || "p1") + "|" + posBase(m);
function getPos(m) { const all = readJSON(POS_KEY) || {}; return all[posKey(m)] || ((S.profile || "p1") === "p1" ? all[posBase(m)] : null) || null; }
function setPos(m, p, d) {
  const all = readJSON(POS_KEY) || {};
  all[posKey(m)] = { p: Math.round(p), d: Math.round(d), at: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 300) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 300).forEach((k) => delete all[k]);
  LS.set(POS_KEY, JSON.stringify(all));
}

// ---------- Sources page (#/sources/type/id?s=&e=) ----------
// The quality letter at the left of a source row: the same rule as the TV (data/SourceTier.kt).
const TIER_LEGEND = { S: "4K HDR, REMUX", A: "1080p disc, WEB-DL", B: "WEBRip, HDTV", C: "720p and below" };
function srcTier(f) {
  if (f.stars >= 5) return "S";
  if (f.stars === 4 && f.resolution === "4K" && f.hdr && f.hdr.length) return "S";
  if (f.stars === 4) return "A";
  return f.stars === 3 ? "B" : "C";
}
const tierLegendHtml = () => `<div class="tier-legend">${Object.keys(TIER_LEGEND).map((t) => `<span><span class="tier tier-${t}">${t}</span>${TIER_LEGEND[t]}</span>`).join("")}</div>`;
function srcRow(r, i) {
  if (r.source.iptv) {
    const s = r.source, parts = [`<span class="in">&#128250; IPTV</span>`];
    if (s.resolution) parts.push(`<span class="bdg${s.resolution === "4K" || s.resolution === "1080p" ? " hi" : ""}">${esc(s.resolution)}</span>`);
    parts.push(`<span class="so">${esc(s.title)}</span>`, `<span class="sz">${esc(String(s.ext || "").toUpperCase())}</span>`, `<span class="ad">${esc(s.addon)}</span>`);
    return `<button class="src iptv" data-src="${i}" title="${esc(s.title + " (no Real-Debrid needed)")}">${parts.join("")}</button>`;
  }
  const f = r.info;
  const bad = r.bad ? `<span class="bdg badsrc" title="Stopped far short of the title on a device in this house">Incomplete</span>` : "";
  const tier = srcTier(f);
  const st = bad + `<span class="tier tier-${tier}" aria-label="Quality ${tier}: ${TIER_LEGEND[tier]}">${tier}</span>`;
  const parts = [st];
  if (f.resolution) parts.push(`<span class="bdg${f.resolution === "4K" || f.resolution === "1080p" ? " hi" : ""}">${esc(f.resolution)}</span>`);
  f.hdr.forEach((h) => parts.push(`<span class="bdg">${esc(h)}</span>`));
  if (f.audio) parts.push(`<span class="bdg">${esc(f.audio)}</span>`);
  if (f.source) parts.push(`<span class="so">${esc(f.source)}</span>`);
  if (f.sizeLabel) parts.push(`<span class="sz">${esc(f.sizeLabel)}</span>`);
  if (f.rdBlocked) parts.push(`<span class="dl">May be blocked</span>`);
  else if (f.instant) parts.push(`<span class="in">&#9889; Instant</span>`);
  else if (f.download) parts.push(`<span class="dl">&#9203; Download</span>`);
  parts.push(`<span class="ad">${esc(r.source.addon)}</span>`);
  const tip = (r.source.name + "\n" + r.source.title).trim();
  return `<button class="src" data-src="${i}" title="${esc(tip)}">${parts.join("")}</button>`;
}
async function renderSources(v, tok, type, id, q) {
  let season = type === "tv" ? +q.get("s") || 0 : 0, episode = type === "tv" ? +q.get("e") || 0 : 0;
  v.innerHTML = `<div class="page"><div class="sk sk-line" style="width:40%;height:30px"></div><div class="sk sk-line" style="width:25%"></div>${Array.from({ length: 6 }, () => `<div class="sk" style="height:46px;margin:8px 0;max-width:980px"></div>`).join("")}</div>`;
  let d;
  try { d = await api.details(type, id); } catch (e) {
    if (tok === routeTok) v.innerHTML = `<div class="notice"><h2>Couldn't load this title</h2><p class="muted">${esc(e.message)}</p><button class="btn" data-act="reload">Try again</button></div>`;
    return;
  }
  if (tok !== routeTok) return;
  const t = norm(d, type);
  if (!t) { v.innerHTML = `<div class="notice"><h2>Not available</h2></div>`; return; }
  const imdb = d.imdb_id || (d.external_ids && d.external_ids.imdb_id) || "";
  if (type === "tv" && (season <= 0 || episode <= 0)) {
    const c = contFor(type, id);
    if (c && c.season > 0 && c.episode > 0) { season = c.season; episode = c.episode; }
    else { const s1 = (d.seasons || []).find((s) => s.season_number > 0); season = s1 ? s1.season_number : 1; episode = 1; }
  }
  const runtimeMin = type === "movie" ? d.runtime || 0 : (d.episode_run_time || [])[0] || 0;
  const meta = { type, id, name: t.name, poster: t.poster, backdrop: t.backdrop, season, episode, runtimeMin,
    label: type === "tv" ? `${t.name}  S${season} E${episode}` : t.name };
  document.title = meta.label + " | Jarvis";
  const back = `#/title/${type}/${id}`;
  const head = `<a class="muted" href="${back}" style="font-size:13px;font-weight:600">&#8249; ${esc(t.name)}</a>
    <div class="srchead"><h1 style="margin-bottom:0">Play here</h1><div class="lbl">${esc(meta.label)}${siOpts().slow ? " · Slow connection: smaller files first" : ""}</div></div>`;
  const tvBtn = `<button class="btn" ${playAttrs(t, season, episode)}>&#9654; Play on TV</button>`;
  const ivOn = IV.has();
  if (!imdb && !ivOn) { v.innerHTML = `<div class="page">${head}<p class="muted">This title has no IMDb id yet, so your addons can't look it up.</p><div class="actions">${tvBtn}</div></div>`; return; }
  if (!addonUrls().length && !ivOn) {
    v.innerHTML = `<div class="page">${head}<div class="panel" style="margin-top:14px"><h2>No addons yet</h2>
      <p class="muted">${S.link ? "Your TV hasn't sent any addons. Add one on the TV or the Control page, then tap Refresh from TV. Or add one on this phone in Settings > Addons." : "Add an addon in Settings > Addons, or link your TV to use its addons."}</p>
      <div class="rowf" style="margin-top:10px">${S.link ? `<button class="btn small primary" data-act="retry">Refresh from TV</button>` : `<a class="btn small primary" href="#/pair">Link your TV</a>`}<a class="btn small" href="#/settings">Settings</a></div></div></div>`;
    return;
  }
  v.innerHTML = `<div class="page">${head}
    <div class="actions"><button class="btn primary" id="bestBtn" disabled>&#9889; Best source</button>${tvBtn}</div>
    <div class="srcstatus" id="srcStatus" role="status" aria-live="polite">${ivOn ? (addonUrls().length && imdb ? "Asking your addons and your IPTV provider…" : "Asking your IPTV provider…") : "Asking your addons…"}</div>
    <div class="srcs" id="srcList">${Array.from({ length: 6 }, () => `<div class="sk" style="height:46px"></div>`).join("")}</div></div>`;
  const status = $("#srcStatus", v), listEl = $("#srcList", v), bestBtn = $("#bestBtn", v);
  const say = (msg, bad) => { status.textContent = msg; status.classList.toggle("bad", !!bad); };
  // A failure that Real-Debrid on this device would fix (TV off): add a button to that setting.
  const sayErr = (err, tail) => {
    say(((err && err.message) || "Could not open this source") + (tail || ""), true);
    if (err && (err.tvOff || err.message === NO_RD)) status.insertAdjacentHTML("beforeend", ` <a class="btn small" href="#/settings" style="margin-left:6px">Open Settings</a>`);
  };
  let list;
  try { list = await fetchStreams(type, imdb, season, episode, id); } catch (e) { list = []; }
  if (tok !== routeTok) return;
  const opts = siOpts();
  // Your IPTV provider's copies first (already best first), then the addons' sources, ranked.
  const ivList = list.filter((s) => s.iptv), ivRows = ivList.map((s) => ({ source: s, info: {} }));
  list = list.filter((s) => !s.iptv);
  const a = SI.arrange(list, type === "tv", opts);
  // Files the house flagged as incomplete for this title (any device): marked, listed last, tried last.
  const tk = SH.titleKey(type, id, season, episode), keyOf = new Map();
  await Promise.all(list.map(async (s) => { try { keyOf.set(s, await SH.key(s)); } catch {} }));
  let bad = SH.flagged(tk);
  try { bad = await Promise.race([SH.refresh(tk), new Promise((r) => setTimeout(() => r(SH.flagged(tk)), 4000))]); } catch {}
  if (tok !== routeTok) return;
  const badRow = (r) => bad.has(keyOf.get(r.source));
  a.visible = SH.demote(a.visible, bad, (r) => keyOf.get(r.source)); a.hidden = SH.demote(a.hidden, bad, (r) => keyOf.get(r.source));
  a.visible.concat(a.hidden).forEach((r) => { r.bad = badRow(r); });
  let rows = ivRows.concat(a.visible), showHidden = false;
  const ivNote = ivOn && S.iptvReport === "failed" ? " Your IPTV provider's library didn't load." : "";
  if (!list.length && !ivList.length) {
    // Say why: no addons on this device, addons that didn't answer (blocked network), or really nothing found.
    const rep = Object.entries(S.addonReport || {}), bad = rep.filter(([, r]) => r !== "ok");
    const msg = !addonUrls().length ? "No addons on this device yet. Open Jarvis once with a TV on, or connect with a code (Settings > House and devices), so it gets your addons."
      : bad.length ? `${bad.length === rep.length ? "Your addons" : "Some addons"} didn't answer (${bad.map(([n, r]) => n + ": " + r).join(", ")}). Something on this network is blocking them: a VPN, iCloud Private Relay, or Limit IP Address Tracking. Turn those off for Wi-Fi and try again.`
      : !addonUrls().length || !imdb ? (ivOn ? (S.iptvReport === "failed" ? "Couldn't load your IPTV provider's library. Try again in a minute." : "Your IPTV provider has no copy of this title.") : "No sources found.")
      : "Your addons answered but list no sources for this title yet. New talk shows and specials often have none.";
    say(msg + (msg.includes("IPTV") ? "" : ivNote), true); listEl.innerHTML = ""; S.streamCache.clear(); return;
  }
  const nAll = ivList.length + a.visible.length + a.hidden.length;
  say(`${nAll} source${nAll === 1 ? "" : "s"}${ivList.length ? `, ${ivList.length} from your IPTV provider` : ""}. Tap one, or let Best source pick.${ivNote}`);
  bestBtn.disabled = false;
  const draw = () => {
    const all = ivRows.concat(showHidden ? a.visible.concat(a.hidden) : a.visible);
    rows = all;
    listEl.innerHTML = (all.some((r) => r.info) ? tierLegendHtml() : "") + all.map(srcRow).join("") + (a.hidden.length && !showHidden
      ? `<button class="srcmore" id="showHidden">Show ${a.hidden.length} hidden source${a.hidden.length === 1 ? "" : "s"} (CAM releases, files over the size limit)</button>` : "");
  };
  draw();
  // From the player: that source was cut off. Pick another one at once (flagged files go last).
  if (q.get("best") === "1") setTimeout(() => { if (tok === routeTok && !bestBtn.disabled) bestBtn.click(); }, 0);
  let busy = false;
  const lock = (on) => { busy = on; bestBtn.disabled = on; $$(".src", listEl).forEach((b) => { b.disabled = on; }); };
  async function go(s, o) {
    const res = await resolveHere(s, meta, { alive: () => tok === routeTok, ...(o || {}) });
    if (tok !== routeTok) return true;
    // The file's own length against the title's (209 minutes for The Irishman): a cut-off file betrays itself
    // here, before it plays. A file whose header still says full length is caught by the player instead.
    const lenMs = await rdLength(res);
    const exp = SH.expected(0, (meta.runtimeMin || 0) * 60000, savedDurFor(meta));
    if (tok !== routeTok) return true;
    if (SH.shortSource(lenMs, exp)) {
      const k = keyOf.get(s);
      if (k) {
        SH.mark(tk, k, lenMs);
        bad = SH.flagged(tk);
        a.visible.concat(a.hidden).forEach((r) => { r.bad = badRow(r); });
        draw(); if (busy) lock(true);
      }
      throw new Error(`This source appears incomplete: ${fmtTime(lenMs / 1000)} of ${fmtTime(exp / 1000)}. Pick another source.`);
    }
    say("Getting the stream ready…");
    const cands = await playCandidates(res);
    if (tok !== routeTok) return true;
    // Big files (4K, or 15 GB and up): Real-Debrid's phone version can take ages to start, so they go straight
    // to the player app, which plays the original at full quality.
    const fi = SI.info(s);
    if (fi.resolution === "4K" || (fi.sizeGb || 0) >= 15) { showExternal(res, s, true); return true; }
    if (!cands.length) {
      showExternal(res, s);
      return true;
    }
    S.playing = { key: posKey(meta), meta, cands, back: location.hash.replace(/([?&])best=1&?/, "$1").replace(/[?&]$/, ""), direct: res.direct || "",
      tk, srcKey: keyOf.get(s) || "",
      line: [fi.resolution, fi.source, fi.sizeLabel, s.addon].filter(Boolean).join(" · "),
      res: fi.resolution || "", stepDown: (alive) => lowerCopy(s, alive) };
    location.hash = `#/play/${type}/${id}` + (type === "tv" ? `?s=${season}&e=${episode}` : "");
    return true;
  }
  /**
   * Quality Auto: when a 4K copy struggles in the player, a 1080p copy of the same title (best ranked first, up to
   * 4 tried, the playing one skipped). The player resumes it where the 4K one was. null when none plays here.
   */
  async function lowerCopy(cur, alive) {
    // Files the house flagged as cut off (bad) are skipped too.
    const pool = SI.playOrder(list, type === "tv", opts).filter((x) => x !== cur && SI.info(x).resolution === "1080p" && !SI.wasRefused(x) && !bad.has(keyOf.get(x))).slice(0, 4);
    for (const x of pool) {
      if (!alive()) return null;
      try {
        const r = await resolveHere(x, meta, { alive });
        const c = await playCandidates(r);
        if (c.length) { const f = SI.info(x); return { cands: c, direct: r.direct || "", res: "1080p", srcKey: keyOf.get(x) || "", line: [f.resolution, f.source, f.sizeLabel, x.addon].filter(Boolean).join(" · ") }; }
      } catch (e) { if (e.fatal || e.cancelled) break; }
    }
    return null;
  }
  /** The file is ready but this browser can't play it (MKV on iPhone): hand it to a player app. */
  function showExternal(res, s, big) {
    const ext = (String(res.filename || "").split(".").pop() || "MKV").toUpperCase();
    say("");
    const box = document.createElement("div");
    box.className = "panel"; box.id = "extBox"; box.style.margin = "12px 0";
    const auto = extPref();
    // Where this profile left off (any device). VLC and IINA can't start there: the time is shown to skip to.
    const durGuess = (meta.runtimeMin || 0) * 60000;
    const startMs = resumeAt(meta, durGuess);
    const pick = startMs > 0 ? `<p style="margin-top:8px"><b>Pick up at ${fmtTime(startMs / 1000)}</b> <span class="muted">(where you left off${auto === "infuse" ? "; Infuse starts there" : ". Skip ahead to it in the player"})</span></p>` : "";
    box.innerHTML = `<h2>${auto === "ask" ? "Ready. Open it in a player app" : "Opening in " + EXT_NAME[auto] + "…"}</h2>
      <p class="muted">${big ? `Big file (${esc([SI.info(s).resolution, SI.info(s).sizeLabel].filter(Boolean).join(", "))}): it starts faster and looks best in a player app.` : `${esc(SI.info(s).sizeLabel || "")} ${esc(ext)} file. Browsers can't play ${esc(ext)}.`} ${isMac ? `IINA (free at <a href="https://iina.io" target="_blank" rel="noopener">iina.io</a>) plays it, sound and all.` : "VLC (free on the App Store) plays it, sound and all."}</p>${pick}
      <div class="rowf" style="margin-top:10px;flex-wrap:wrap;gap:8px">
        ${isMac ? `<a class="btn small primary" href="${extUrl("iina", res.direct)}">Open in IINA</a>` : `<a class="btn small primary" href="${extUrl("vlc", res.direct)}">Open in VLC</a>
        <a class="btn small" id="extInfuse" href="${extUrl("infuse", res.direct)}">Open in Infuse</a>`}
        <button class="btn small" type="button" id="extCopy">Copy link</button>
        ${res.rdId ? `<a class="btn small" href="https://real-debrid.com/streaming-${encodeURIComponent(res.rdId)}" target="_blank" rel="noopener">Real-Debrid player</a>` : ""}
      </div>
      <div class="rowf" style="margin-top:10px"><span class="muted">Next time:</span>${extPrefSelect("extPrefBox")}</div>`;
    const old = $("#extBox", v); if (old) old.remove();
    status.after(box);
    $("#extCopy", box).addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(res.direct); toast("Link copied", "ok"); } catch { toast("Couldn't copy here", "warn"); }
    });
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    lock(false);
    // When you come back, Jarvis asks where you stopped (VLC can't say); Infuse reports it itself.
    $$("a.btn", box).forEach((a) => { if (/^(vlc|iina|infuse)/.test(a.getAttribute("href") || "")) a.addEventListener("click", () => noteHandoff(meta, startMs, durGuess)); });
    const inf = isMac ? Promise.resolve("") : infuseLink(meta, res.direct, startMs, durGuess);
    inf.then((l) => { const a = $("#extInfuse", box); if (a && l) a.href = l; });
    // Hand the file straight to the chosen app. iPhone may ask "Open in VLC?" the first time: tap Open.
    if (auto !== "ask") {
      setTimeout(async () => {
        if (tok !== routeTok) return;
        if (auto === "infuse") { location.href = (await inf) || extUrl(auto, res.direct); return; }
        noteHandoff(meta, startMs, durGuess);
        location.href = extUrl(auto, res.direct);
      }, 400);
    }
  }
  /** A copy from your IPTV provider: plain http, so a player app plays it (no Real-Debrid). The link holds the login: never shown. */
  function showIptv(s) {
    say("");
    const here = hereUrl(s.url), auto = here && hereOn() ? "here" : extPref();
    const durGuess = (meta.runtimeMin || 0) * 60000;
    const startMs = resumeAt(meta, durGuess);
    const apps = isMac ? ["iina"] : ["vlc", "infuse"];
    const pick = startMs > 0 ? `<p style="margin-top:8px"><b>Pick up at ${fmtTime(startMs / 1000)}</b> <span class="muted">(where you left off${auto === "infuse" ? "; Infuse starts there" : ". Skip ahead to it in the player"})</span></p>` : "";
    const box = document.createElement("div");
    box.className = "panel"; box.id = "extBox"; box.style.margin = "12px 0";
    box.innerHTML = `<h2>${auto === "here" ? "Playing here…" : auto === "ask" ? "Ready. Open it in a player app" : "Opening in " + EXT_NAME[auto] + "…"}</h2>
      <p class="muted">${esc(s.title)}, from your IPTV provider. No Real-Debrid needed. ${isMac ? "IINA (free at iina.io) plays it." : "VLC (free on the App Store) plays it."}</p>${pick}
      <p class="muted" style="margin-top:6px">If it doesn't start: ${esc(IPTV_ONE)}</p>
      <div class="rowf" style="margin-top:10px;flex-wrap:wrap;gap:8px">${here ? `<button class="btn small" type="button" data-ivapp="here">Play here</button>` : ""}${apps.map((x, i) => `<button class="btn small${i ? "" : " primary"}" type="button" data-ivapp="${x}">Open in ${EXT_NAME[x]}</button>`).join("")}</div>
      <div class="rowf" style="margin-top:10px"><span class="muted">Next time:</span>${extPrefSelect("extPrefBox")}</div>`;
    const old = $("#extBox", v); if (old) old.remove();
    status.after(box);
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    lock(false);
    const inf = isMac ? Promise.resolve("") : infuseLink(meta, s.url, startMs, durGuess);
    const open = async (app) => {
      if (tok !== routeTok) return;
      try { LV.closePlayer(); } catch {} // Live TV here would hold the account's one stream
      if (app === "infuse") { openApp((await inf.catch(() => "")) || iptvAppLink(app, s.url)); return; }
      noteHandoff(meta, startMs, durGuess);
      if (app === "here") { location.href = here; return; }
      openApp(iptvAppLink(app, s.url));
    };
    $$("[data-ivapp]", box).forEach((b) => b.addEventListener("click", () => open(b.dataset.ivapp)));
    if (auto !== "ask") setTimeout(() => open(auto), 400);
  }
  listEl.addEventListener("click", async (e) => {
    if (e.target.closest("#showHidden")) {
      const first = ivRows.length + a.visible.length; showHidden = true; draw();
      const b = listEl.querySelectorAll(".src")[first]; if (b) b.focus();
      return;
    }
    const b = e.target.closest("[data-src]"); if (!b || busy) return;
    const s = rows[+b.dataset.src].source;
    if (s.iptv) { showIptv(s); return; }
    lock(true); say(`Getting stream from ${s.addon}…`);
    const onWait = () => { if (tok === routeTok) say("Waiting to try this source. " + RD_ADD_NOTE); };
    try { await go(s, { onWait }); } catch (err) { if (err.blocked && err.fullGap) SI.markRefused(s); if (tok === routeTok) { sayErr(err); lock(false); } }
  });
  bestBtn.addEventListener("click", async () => {
    if (busy) return;
    // Your IPTV provider first: no Real-Debrid, no add limit. The best copy goes straight to the player app.
    if (ivList.length) { say("Opening your IPTV provider's copy…"); showIptv(ivList[0]); return; }
    lock(true);
    // Resolver.best: the top 8 in list order (CAM and oversized only if nothing else), first that resolves wins.
    // RD refuses many torrents at addMagnet (error 35): likely ones sort last, and ones it refused before are skipped.
    const all = SI.playOrder(list, type === "tv", opts);
    const fresh = all.filter((s) => !SI.wasRefused(s));
    let pool = fresh.length ? fresh : all;
    // Quality Max 1080p: no 4K copy while another one is listed. Auto: no 4K copy whose own bitrate (size over
    // running time) the last measured speed can't carry with 1.2x headroom (QF.startTier).
    const qm = qualityMode(), mem = qmem(), runS = (meta.runtimeMin || (type === "tv" ? 45 : 110)) * 60;
    const tooBig = (s) => { const fi = SI.info(s); if (fi.resolution !== "4K") return false; if (qm === "1080") return true;
      return qm === "auto" && QF.startTier({ now: Date.now(), est: mem.est, estAt: mem.estAt, br: fi.sizeGb > 0 ? fi.sizeGb * 8e9 / runS : 0, down: 0 }).tier === "1080"; };
    if (qm !== "4k") { const lo = pool.filter((s) => !tooBig(s)); if (lo.length && lo.length < pool.length) {
      if (qm === "auto") qlog({ w: "vod", name: meta.label, from: "4K", to: "1080p", why: "slow_network", est: mem.est, note: "Best source skipped " + (pool.length - lo.length) + " 4K copies" });
      pool = lo; } }
    // Sources already in your RD account play with no new add, so they go first (RD allows one new add every 25 s).
    if (rdHere()) {
      let owned = new Set();
      try { owned = new Set((await rdList()).map((x) => String(x.hash || "").toLowerCase())); } catch (e) { if (e.busy) { if (tok === routeTok) { sayErr(e); lock(false); } return; } }
      const hashOf = (s) => (s.infoHash ? s.infoHash.toLowerCase() : s.url ? (hashFromUrl(s.url) || {}).hash || "" : "");
      if (tok !== routeTok) return;
      pool = pool.filter((s) => owned.has(hashOf(s))).concat(pool.filter((s) => !owned.has(hashOf(s))));
    }
    pool = SH.demote(pool, bad, (s) => keyOf.get(s));
    const order = pool.slice(0, 8);
    let last = null;
    for (let i = 0; i < order.length; i++) {
      if (tok !== routeTok) return;
      say(`Finding the best source (${i + 1} of ${order.length})…`);
      const onWait = () => { if (tok === routeTok) say(`Trying source ${i + 1} of ${order.length}. ${RD_ADD_NOTE}`); };
      try { await go(order[i], { onWait }); return; } catch (err) {
        if (err.cancelled || tok !== routeTok) return;
        last = err; if (err.fatal) break;
        if (err.blocked && err.fullGap) SI.markRefused(order[i]);
      }
    }
    if (last && last.blocked) last = new Error("Real-Debrid refused the top sources (error 35). Play again tries the next ones.");
    if (tok === routeTok) { sayErr(last || new Error("No sources found."), last && last.fatal ? "" : " Pick one below."); lock(false); }
  });
}

// >>> QualityFallback (pure: no DOM or storage; tools/webtest/qf-test.mjs runs tools/qf-vectors.json against it, the same file the TV's QualityFallbackTest runs)
// Three parts, the same on the TV (data/QualityFallback.kt):
// 1. monitor: is playback struggling? After the first 10 s: 3 stalls within 60 s, 12 s stalled within 60 s, or one
//    8 s stall. From the start: the measured download speed under 0.7x the stream's bitrate on 2 samples in a row,
//    or under 1.0x on 4. Samples are one per downloaded segment, at least 3 s apart. Between 1.0x and 1.1x a sample
//    neither counts nor resets (a dead band, so speed that wobbles around the bitrate can't flip quality back and
//    forth). It fires once per stream, and a player never steps back up.
// 2. estimator: download speed like hls.js and ExoPlayer: two moving averages (3 s and 9 s half-life), the lower wins.
// 3. startTier: the quality to open with. 1080p when this channel froze in 4K here in the last 7 days, or when the
//    last measured speed (30 min at most) is under 1.2x the stream's bitrate. A remembered freeze is forgotten
//    only when a speed measured after it reaches 1.5x (iPhone measures only in the probe, which may be older). Live sports: Jarvis drops resolution, it never grows the buffer (delay).
const QF = (() => {
  const T = { windowMs: 60000, stalls: 3, totalMs: 12000, longMs: 8000, graceMs: 10000, gapMs: 3000, lowSamples: 4, severeSamples: 2,
    severeRatio: 0.7, resetRatio: 1.1, halfLifeFastS: 3, halfLifeSlowS: 9, minDelayMs: 50, defaultBitrate: 16e6, freshMs: 1800000,
    memoryMs: 7 * 86400000, upRatio: 1.2, clearRatio: 1.5 };
  /** Reason codes in plain words, for the notice log. */
  const WHY = { long_stall: "one freeze lasted 8 s", stalls: "3 freezes in a minute", stall_time: "12 s of freezes in a minute",
    very_slow: "connection under 70% of the stream's bitrate", slow: "connection under the stream's bitrate",
    slow_network: "connection slower than the 4K stream", froze_before: "this channel froze in 4K here before", fast_again: "connection fast enough again" };
  const W = "(?:^|[^a-z0-9])", E = "(?![a-z0-9])";
  const RX4K = new RegExp(W + "(?:4k|uhd|2160p?)" + E, "i"), RX1080 = new RegExp(W + "(?:fhd|1080[pi]?)" + E, "i");
  const RXHD = new RegExp(W + "hd" + E, "i"), RXSD = new RegExp(W + "(?:sd|720p?|576p?|480p?)" + E, "i");
  /** Quality from a name: 4 = 4K, 3 = 1080p, 2 = HD, 1 = SD or 720p, 0 = not stated. */
  const tierOf = (n) => { n = String(n || ""); return RX4K.test(n) ? 4 : RX1080.test(n) ? 3 : RXHD.test(n) ? 2 : RXSD.test(n) ? 1 : 0; };
  const is4k = (name, height) => (+height || 0) >= 1600 || tierOf(name) === 4;
  /** The struggle detector. Times are ms (Date.now() in the app, made-up numbers in the tests); rates are bits per second. */
  function monitor(t0) {
    let start = t0, stalls = [], low = 0, severe = 0, lastSample = -Infinity, fired = false;
    const open = () => stalls.length && stalls[stalls.length - 1][1] == null;
    return {
      /** A new stream (or a new source of the same stream). */
      restart(t) { start = t; stalls = []; low = 0; severe = 0; lastSample = -Infinity; fired = false; },
      /** The picture froze to buffer. Ignored during the first 10 s. */
      stall(t) { if (!open() && t - start >= T.graceMs) stalls.push([t, null]); },
      /** Playing again. */
      resume(t) { if (open()) stalls[stalls.length - 1][1] = t; },
      /** The buffering came from a seek: not counted. */
      cancel() { if (open()) stalls.pop(); },
      /** One downloaded segment: its own download speed and the stream's bitrate. */
      sample(t, bps, bitrate) {
        if (t - lastSample < T.gapMs) return;
        lastSample = t;
        if (!(bps > 0) || !(bitrate > 0)) { low = 0; severe = 0; return; }
        const r = bps / bitrate;
        if (r < T.severeRatio) { severe++; low++; }
        else if (r < 1) { low++; severe = 0; }
        else if (r >= T.resetRatio) { low = 0; severe = 0; }
        else severe = 0; // dead band: keeps the count
      },
      /** "" while fine, else a reason code (see WHY). Once it fires it stays quiet until restart(). */
      check(t) {
        if (fired) return "";
        const from = t - T.windowMs;
        stalls = stalls.filter((s) => s[1] == null || s[1] > from);
        let why = "";
        const cur = open() ? stalls[stalls.length - 1] : null;
        const total = stalls.reduce((a, s) => a + Math.max(0, (s[1] == null ? t : s[1]) - Math.max(s[0], from)), 0);
        if (cur && t - cur[0] >= T.longMs) why = "long_stall";
        else if (stalls.filter((s) => s[0] > from).length >= T.stalls) why = "stalls";
        else if (total >= T.totalMs) why = "stall_time";
        else if (severe >= T.severeSamples) why = "very_slow";
        else if (low >= T.lowSamples) why = "slow";
        if (why) fired = true;
        return why;
      },
    };
  }
  /** hls.js EwmaBandWidthEstimator: add(bytes, ms) per download; estimate() in bits per second, 0 before any. */
  function estimator() {
    const ewma = (hl) => { const a = Math.exp(Math.log(0.5) / hl); let est = 0, tw = 0;
      return { add(w, v) { const k = Math.pow(a, w); est = v * (1 - k) + k * est; tw += w; }, get() { const z = 1 - Math.pow(a, tw); return z ? est / z : est; }, w: () => tw }; };
    const fast = ewma(T.halfLifeFastS), slow = ewma(T.halfLifeSlowS);
    return {
      add(bytes, ms) { if (!(bytes > 0)) return; const s = Math.max(+ms || 0, T.minDelayMs) / 1000, v = 8 * bytes / s; fast.add(s, v); slow.add(s, v); },
      estimate() { return fast.w() > 0.001 ? Math.min(fast.get(), slow.get()) : 0; },
    };
  }
  /** The quality to open with (see the top). {tier: "4k" | "1080", why, clear: forget the remembered freeze}. */
  function startTier(o) {
    const br = o.br > 0 ? o.br : T.defaultBitrate;
    const fresh = o.est > 0 && o.now - o.estAt <= T.freshMs;
    if (o.down > 0 && o.now - o.down <= T.memoryMs) {
      return fresh && o.estAt > o.down && o.est >= T.clearRatio * br ? { tier: "4k", why: "fast_again", clear: true } : { tier: "1080", why: "froze_before", clear: false };
    }
    if (fresh && o.est < T.upRatio * br) return { tier: "1080", why: "slow_network", clear: false };
    return { tier: "4k", why: "", clear: false };
  }
  /**
   * The lower copy of the same live channel: the same guide key (keyOf), not 4K. Best: 1080p, then HD, then a name
   * with no quality, then SD. Ties keep the playlist order. ok(ch) filters out channels this browser can't play.
   * Returns the index in list, or -1.
   */
  function liveSibling(list, cur, keyOf, ok) {
    const k = keyOf(cur.raw || cur.name); if (!k) return -1;
    const score = { 3: 4, 2: 3, 0: 2, 1: 1 };
    let best = -1, bestScore = 0;
    (list || []).forEach((ch, i) => {
      if (ch === cur || ch.url === cur.url) return;
      const tr = tierOf(ch.raw || ch.name); if (tr === 4) return;
      if (keyOf(ch.raw || ch.name) !== k || (ok && !ok(ch))) return;
      if (score[tr] > bestScore) { best = i; bestScore = score[tr]; }
    });
    return best;
  }
  /** hls.js levels: the highest one at or under 1080 lines, or -1 when none is lower than the top. */
  function capLevel(levels) {
    const hs = (levels || []).map((l) => +(l && l.height) || 0);
    if (hs.length < 2 || !hs.some((h) => h >= 1600)) return -1;
    let best = -1;
    hs.forEach((h, i) => { if (h > 0 && h <= 1080 && (best < 0 || h > hs[best])) best = i; });
    return best;
  }
  /**
   * An HLS playlist, for the probe before a 4K channel opens: {master: true} for a multi-quality playlist (the player
   * picks), else the segment to time (the second newest: the newest may still be growing) with its length in s.
   */
  function parsePlaylist(text, base) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim());
    if (!lines.some((l) => l.startsWith("#EXTM3U"))) return null;
    if (lines.some((l) => l.startsWith("#EXT-X-STREAM-INF"))) return { master: true };
    const segs = [];
    let dur = 0;
    for (const l of lines) {
      if (l.startsWith("#EXTINF:")) dur = parseFloat(l.slice(8)) || 0;
      else if (l && !l.startsWith("#") && dur > 0) { segs.push({ url: abs(l, base), dur }); dur = 0; }
    }
    if (!segs.length) return null;
    return { master: false, seg: segs[Math.max(0, segs.length - 2)] };
  }
  function abs(u, base) { try { return new URL(u, base).href; } catch { return u; } }
  /** One timed segment download: speed and the stream's own bitrate (bits per second; 0 when unknown). */
  function probeResult(bytes, ms, segDurS, complete) {
    return { est: bytes > 0 && ms > 0 ? 8 * bytes * 1000 / Math.max(ms, T.minDelayMs) : 0, br: complete && segDurS > 0 ? 8 * bytes / segDurS : 0 };
  }
  return { T, WHY, tierOf, is4k, monitor, estimator, startTier, liveSibling, capLevel, parsePlaylist, probeResult };
})();
// <<< QualityFallback

// Quality on this device: "auto" (step down to 1080p when 4K struggles), "4k" (never step down), "1080" (never 4K).
const QUALITY_KEY = "mcdtv_web_quality";
const qualityMode = () => { const v = LS.get(QUALITY_KEY); return v === "4k" || v === "1080" ? v : "auto"; };
const QUALITY_NAME = { auto: "Auto", "4k": "Prefer 4K", "1080": "Max 1080p" };
const STEPPED = "Switched to 1080p for smoother playback";
// Per device, never synced: the last measured download speed, and per live channel (guide key) its measured 4K
// bitrate and when it last froze into a step down here. startTier reads it before a 4K channel opens.
const QMEM_KEY = "mcdtv_web_qmem", QLOG_KEY = "mcdtv_web_qlog";
function qmem() {
  const m = readJSON(QMEM_KEY);
  return m && typeof m === "object" ? { est: +m.est || 0, estAt: +m.estAt || 0, ch: m.ch && typeof m.ch === "object" ? m.ch : {} } : { est: 0, estAt: 0, ch: {} };
}
function qmemSave(f) {
  const m = qmem(); f(m);
  const ks = Object.keys(m.ch);
  if (ks.length > 60) ks.sort((x, y) => (m.ch[x].at || 0) - (m.ch[y].at || 0)).slice(0, ks.length - 60).forEach((k) => delete m.ch[k]);
  LS.set(QMEM_KEY, JSON.stringify(m));
}
let speedSavedAt = 0;
/** A measured download speed (bits per second). Saved at most every 10 s. */
function noteSpeed(bps, force) {
  if (!(bps > 0) || (!force && Date.now() - speedSavedAt < 10000)) return;
  speedSavedAt = Date.now();
  qmemSave((m) => { m.est = Math.round(bps); m.estAt = Date.now(); });
}
function noteChannel(key, o) { if (key) qmemSave((m) => { m.ch[key] = Object.assign(m.ch[key] || {}, o, { at: Date.now() }); }); }
const mbps = (b) => (b > 0 ? (b / 1e6).toFixed(1) + " Mbps" : "");
/** Every quality change (up-front picks, step downs, the player's own switches), newest first, the last 40. */
function qlog(e) {
  const a = readJSON(QLOG_KEY), list = Array.isArray(a) ? a : [];
  list.unshift(Object.assign({ t: Date.now() }, e));
  LS.set(QLOG_KEY, JSON.stringify(list.slice(0, 40)));
}
/** "8:41 PM ESPN: 4K to 1080p (3 freezes in a minute). Connection 5.1 Mbps, stream 18.0 Mbps." */
function qlogLine(e) {
  const tm = new Date(e.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const nums = [e.est ? "connection " + mbps(e.est) : "", e.br ? "stream " + mbps(e.br) : ""].filter(Boolean).join(", ");
  return `${tm} ${e.name || "Video"}: ${e.from || "?"} to ${e.to || "?"}${e.why ? " (" + (QF.WHY[e.why] || e.why) + ")" : ""}.${nums ? " " + nums[0].toUpperCase() + nums.slice(1) + "." : ""}`;
}
/** A short notice over the video. Also a caption, so it shows in the iPhone's own full screen player. */
function playerNote(vid, text) {
  const stage = vid && vid.closest(".pl-stage");
  if (stage) {
    let n = stage.querySelector(".pl-note");
    if (!n) { n = document.createElement("div"); n.className = "pl-note"; n.setAttribute("role", "status"); stage.appendChild(n); }
    n.textContent = text; n.classList.add("on");
    clearTimeout(n._t); n._t = setTimeout(() => n.classList.remove("on"), 5000);
  }
  try {
    const tr = vid._noteTrack || (vid._noteTrack = vid.addTextTrack("captions", "Jarvis", "en"));
    tr.mode = "showing";
    // Live streams start at any time and a new source restarts the clock: the cue covers all of it for 5 s.
    const c = new (window.VTTCue || window.TextTrackCue)(0, 1e9, text);
    tr.addCue(c);
    setTimeout(() => { try { tr.removeCue(c); } catch {} }, 5000);
  } catch {}
}

// ---------- Player page (#/play/type/id?s=&e=) ----------
function fmtTime(sec) { sec = Math.max(0, Math.floor(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); }
// >>> VodPlayer (pure: tools/webtest/vp-test.mjs runs this block; STATE-MACHINES.md, "Web VOD player")
const VP = (() => {
  // One value. phase: opening (a way to play is loading), tap (waiting for a tap to start), playing, stuck (nothing new for
  // 45 s: plays on if the data comes back), switching (this file is no good: the page moves to another source; final).
  // i: which way of playing the source. goodT: the last second that played normally here. best: the same over every way.
  const start = () => ({ phase: "opening", i: 0, goodT: 0, best: 0, seeking: false, resumed: false });
  function on(s, e) {
    if (s.phase === "switching") return s;
    switch (e.type) {
      case "load": return { ...s, phase: "opening", i: e.i, goodT: 0, seeking: false, resumed: false };
      case "needtap": return s.phase === "opening" ? { ...s, phase: "tap" } : s;
      case "tapped": return s.phase === "tap" ? { ...s, phase: "opening" } : s;
      case "playing": return { ...s, phase: "playing" };
      case "resumed": return { ...s, resumed: true };
      case "seeking": return { ...s, seeking: true };
      case "seeked": return { ...s, seeking: false, goodT: e.t, best: Math.max(s.best, e.t) };
      case "time": {
        const step = e.t - s.goodT;
        if (s.seeking || step < 0 || step > 5) return s;
        return { ...s, goodT: e.t, best: Math.max(s.best, e.t), phase: s.phase === "stuck" && step > 0 ? "playing" : s.phase };
      }
      case "stuck": return s.phase === "playing" ? { ...s, phase: "stuck" } : s;
      case "switch": return { ...s, phase: "switching" };
    }
    return s;
  }
  /** Moved ahead with no seek: the data ran out at goodT and the browser jumped to the header's end. */
  const jumped = (s, t) => !s.seeking && s.phase !== "switching" && t - s.goodT > 5;
  /** Where an "ended" really is, in seconds. */
  const endAt = (s, t, dur) => (dur - s.goodT > 30 ? s.goodT : t);
  /** The position on screen is the viewer's (not a false end after a stop). */
  const savable = (s) => s.phase !== "switching" && s.phase !== "stuck";
  return { start, on, jumped, endAt, savable };
})();
// <<< VodPlayer
function renderPlayer(v, tok, type, id, q) {
  const P = S.playing;
  const want = posKey({ type, id, season: +q.get("s") || 0, episode: +q.get("e") || 0 });
  if (!P || P.key !== want) {
    document.body.classList.remove("playmode");
    v.innerHTML = `<div class="notice"><h2>Pick a source</h2><p class="muted">Choose a source to play this here.</p>
      <div class="actions"><a class="btn primary" href="#/sources/${type}/${id}${type === "tv" && q.get("s") ? `?s=${+q.get("s")}&e=${+q.get("e")}` : ""}">Show sources</a></div></div>`;
    return;
  }
  const m = P.meta;
  document.title = m.label + " | Jarvis";
  // The original file in a player app: the way out when the in-app version won't start.
  const vlcBtn = P.direct ? (isMac ? `<a class="btn small primary" href="${extUrl("iina", P.direct)}">Open in IINA</a>`
    : `<a class="btn small primary" href="${extUrl("vlc", P.direct)}">Open in VLC</a>`) : "";
  const bd = m.backdrop ? ` poster="${IMG}w1280${esc(m.backdrop)}"` : "";
  v.innerHTML = `<div class="player">
    <div class="pl-top"><a class="pl-back" href="${esc(P.back)}" aria-label="Back to sources">&#8249; Back</a>
      <div class="pl-title"><b>${esc(m.label)}</b><span class="muted" id="plLine">${esc(P.line)}</span></div></div>
    <div class="pl-stage"><video id="vid" controls playsinline webkit-playsinline preload="auto"${bd}></video>
      <button class="pl-tap hidden" id="plTap" type="button" aria-label="Play"><i aria-hidden="true">&#9654;</i>Tap to play</button>
      <div class="pl-msg hidden" id="plMsg"><p id="plMsgText"></p><div class="rowf" style="justify-content:center;gap:8px;flex-wrap:wrap">${vlcBtn}<a class="btn small${vlcBtn ? "" : " primary"}" id="plOther" href="${esc(P.back)}">Pick another source</a></div></div></div>
    <div class="pl-bar"><button class="btn primary big" id="fsBtn">&#9974; Full screen</button>
      <a class="btn" href="${esc(P.back)}">Other sources</a>${vlcBtn.replace("btn small primary", "btn")}
      <button class="btn" ${playAttrs({ type, id, name: m.name }, m.season, m.episode)}>&#9654; Play on TV instead</button></div></div>`;
  const vid = $("#vid", v), msg = $("#plMsg", v);
  let s = VP.start();
  const did = (type, x) => { s = VP.on(s, { type, ...x }); };
  let lastSave = 0, lastRelay = 0, gone = false;
  const BAD_FORMAT = "This file's format can't play in a browser. Try another source.";
  const showMsg = (text) => { $("#plMsgText", v).textContent = text; msg.classList.remove("hidden"); };
  const kindLabel = { hls: "Real-Debrid stream", mp4: "Real-Debrid stream (MP4)", webm: "Real-Debrid stream (WebM)", direct: "Original file" };
  const tapBtn = $("#plTap", v);
  let watchdog = 0;
  let stallT = 0;
  // Quality Auto: a 4K copy that keeps freezing is swapped for a 1080p copy of the same title (see QF).
  const mon = QF.monitor(Date.now());
  let resumeSec = null, stepping = false;
  vid.addEventListener("playing", () => { did("playing"); mon.resume(Date.now()); tapBtn.classList.add("hidden"); clearTimeout(stallT); if (!msg.classList.contains("hidden") && msg.dataset.stall) msg.classList.add("hidden"); });
  vid.addEventListener("seeking", () => mon.cancel());
  vid.addEventListener("waiting", () => { if (s.phase === "playing" && !s.seeking && !vid.paused) mon.stall(Date.now()); });
  const qTimer = setInterval(() => {
    if (gone) { clearInterval(qTimer); return; }
    if (s.phase !== "playing" || stepping || !P.stepDown || qualityMode() !== "auto" || !QF.is4k(P.res, vid.videoHeight)) return;
    const why = mon.check(Date.now());
    if (why) stepDown(why);
  }, 1000);
  async function stepDown(why) {
    stepping = true;
    let alt = null;
    try { alt = await P.stepDown(() => !gone); } catch {}
    qlog({ w: "vod", name: m.label, from: "4K", to: alt ? "1080p" : "4K", why, note: alt ? alt.line : "no 1080p copy plays here" });
    if (gone || !alt) { P.stepDown = null; stepping = false; return; } // no 1080p copy: keep playing this one
    const at = vid.currentTime || 0;
    if (at > 5) save(false);
    Object.assign(P, { cands: alt.cands, direct: alt.direct, line: alt.line, res: alt.res, srcKey: alt.srcKey, stepDown: null });
    resumeSec = at;
    load(0);
    playerNote(vid, STEPPED);
    stepping = false;
  }
  /** The timers run only while the video is really trying to play (not while it waits for a tap). */
  function arm() {
    clearTimeout(stallT); clearTimeout(watchdog);
    // Still spinning after 20 s (Real-Debrid is still making a phone version of a big file): offer the player app.
    stallT = setTimeout(() => { if (!gone && s.phase === "opening" && P.direct) { showMsg("This is taking a while. Real-Debrid is still preparing a phone version of this file. Open it in " + (isMac ? "IINA" : "VLC") + " instead, or pick another source."); msg.dataset.stall = "1"; } }, 20000);
    // Nothing loads within 25 s (the format can't play here, or the server never answers): try the next way.
    watchdog = setTimeout(() => { if (!gone && vid.readyState < 1) next(); }, 25000);
  }
  /** iPhone blocks autoplay until a tap: show the big Play button and hold the timers until it is tapped. */
  function needTap() {
    if (gone || s.phase !== "opening") return;
    did("needtap");
    clearTimeout(stallT); clearTimeout(watchdog);
    tapBtn.classList.remove("hidden");
  }
  function tryPlay() {
    let p;
    try { p = vid.play(); } catch (e) { p = Promise.reject(e); }
    if (p && p.then) {
      p.then(() => tapBtn.classList.add("hidden"), (e) => { if (e && e.name === "NotAllowedError") needTap(); });
    } else {
      // Older browsers return nothing: if it is still paused a moment later, ask for a tap.
      setTimeout(() => { if (vid.paused && !vid.error) needTap(); }, 1500);
    }
  }
  tapBtn.addEventListener("click", () => { did("tapped"); tapBtn.classList.add("hidden"); arm(); tryPlay(); });
  // Started another way (the video's own controls, Full screen): the timers start now too.
  vid.addEventListener("play", () => { if (!tapBtn.classList.contains("hidden")) { did("tapped"); tapBtn.classList.add("hidden"); arm(); } });
  function load(i) {
    did("load", { i });
    const c = P.cands[i];
    mon.restart(Date.now());
    arm();
    msg.classList.add("hidden");
    $("#plLine", v).textContent = [P.line, kindLabel[c.kind]].filter(Boolean).join(" · ");
    vid.src = c.url;
    vid.load();
    tryPlay();
  }
  function next() {
    if (gone) return;
    clearTimeout(watchdog);
    if (s.phase === "switching") return;
    if (s.i < P.cands.length - 1) load(s.i + 1);
    // Every way failed, but one of them played: the file is cut off where the best one stopped.
    else if (s.best > 0 && SH.incomplete(s.best * 1000, expected())) broken(s.best * 1000, s.best * 1000);
    else showMsg(BAD_FORMAT);
  }
  // Lengths: this file's, the title's runtime, and the one another device saved. A cut-off file must not
  // shorten the title, or a stop there would read as "watched" on every device (SH.progressDur).
  const runtime = (m.runtimeMin || 0) * 60000;
  const savedDur = savedDurFor(m);
  const vidDur = () => (isFinite(vid.duration) && vid.duration > 0 ? vid.duration * 1000 : 0);
  const expected = () => SH.expected(vidDur(), runtime, savedDur);
  const durMs = () => SH.progressDur(vidDur(), runtime, savedDur);
  let resumeMs = 0;
  /** This file stops for good at [atMs], far short of the title: flag it for the house and switch sources. */
  function broken(atMs, playedTo) {
    if (s.phase === "switching" || gone) return;
    did("switch");
    // Where it really stopped (not the end it may have jumped to). Never played here: keep the saved spot.
    const at = playedTo != null ? playedTo : Math.min(vid.currentTime * 1000, atMs);
    if (at > 5000) save(true, at);
    if (P.srcKey && P.tk) SH.mark(P.tk, P.srcKey, atMs);
    const spot = fmtTime(Math.max(at, resumeMs) / 1000);
    const href = P.back + (P.back.includes("?") ? "&" : "?") + "best=1", here = location.hash;
    showMsg(`This source appears incomplete. It stops at ${fmtTime(atMs / 1000)}. Switching to another source at ${spot}…`);
    const a = $("#plOther", v); if (a) { a.href = href; a.textContent = "Play another source"; }
    try { vid.pause(); } catch {}
    setTimeout(() => { if (!gone && location.hash === here) location.hash = href; }, 6000);
  }
  // Playing but stuck for 45 s with nothing new loaded: a file that dies at this spot.
  let lastT = -1, lastMove = Date.now();
  const stallWatch = setInterval(() => {
    if (gone) { clearInterval(stallWatch); return; }
    const t = vid.currentTime;
    if (s.phase !== "playing" || vid.paused || vid.ended || t !== lastT) { lastT = t; lastMove = Date.now(); return; }
    if (Date.now() - lastMove < 45000 || vid.readyState >= 3) return;
    if (SH.incomplete(t * 1000, expected())) { broken(t * 1000); return; }
    save(true); // where it stopped; it plays on by itself if the data comes back
    did("stuck");
    const a = $("#plOther", v); if (a) a.href = P.back + (P.back.includes("?") ? "&" : "?") + "best=1";
    showMsg(`This source stopped loading at ${fmtTime(t)}. Pick another source. Jarvis resumes there.`);
    msg.dataset.stall = "1";
  }, 5000);
  // The last point that played normally. When a file's data runs out, browsers can jump straight to the
  // header's end (3:29:00 for a file cut at 34:50) and fire "ended": that jump is a stop here, not the end.
  vid.addEventListener("seeking", () => did("seeking"));
  vid.addEventListener("seeked", () => did("seeked", { t: vid.currentTime }));
  vid.addEventListener("timeupdate", () => {
    const t = vid.currentTime;
    const was = s.phase;
    did("time", { t });
    if (was === "stuck" && s.phase === "playing") msg.classList.add("hidden");
    if (VP.jumped(s, t) && SH.incomplete(s.goodT * 1000, expected())) broken(s.goodT * 1000);
  });
  function save(sendTv, atMs) {
    if (!VP.savable(s) && atMs == null) return; // the stop is saved; the player may sit at a false end now
    const pos = atMs != null ? atMs : vid.currentTime * 1000, dur = durMs();
    if (!(pos > 5000) || !(dur > 0)) return;
    setPos(m, pos, dur);
    lastSave = Date.now();
    if (sendTv) { lastRelay = Date.now(); RC.push(m, Math.min(pos, dur), dur); } // the house's other devices (every 2 minutes, and on pause / leave)
    if (sendTv && S.link && S.key) {
      relaySend({ cmd: "progress", type: m.type, id: m.id, season: m.season, episode: m.episode,
        position_ms: Math.round(Math.min(pos, dur)), duration_ms: Math.round(dur), name: m.name,
        poster: m.poster || "", backdrop: m.backdrop || "", ts: Date.now(), ...(S.profile ? { profile: S.profile } : {}) }).catch(() => {});
    }
  }
  vid.addEventListener("error", next);
  vid.addEventListener("loadeddata", () => {
    // Sound but no picture: the browser can't decode this video (HEVC in some browsers). Try the next way.
    if (P.cands[s.i].kind !== "hls" && vid.videoWidth === 0 && vid.videoHeight === 0) { if (s.i < P.cands.length - 1) next(); else showMsg(BAD_FORMAT); }
  });
  vid.addEventListener("loadedmetadata", () => {
    clearTimeout(watchdog);
    if (s.resumed) return;
    did("resumed");
    // After a quality step down: the same moment (the 1080p copy picks up where the 4K one was). Else where this
    // profile left off on any device (this browser, the cloud, the TV's list). Either way it is the resume point below.
    const stepAt = resumeSec; resumeSec = null;
    const at = stepAt != null ? stepAt : resumeAt(m, expected()) / 1000;
    resumeMs = at * 1000;
    // This file is far shorter than the title: flag it. Past its end already? Switch now, else at its end.
    const vd = vidDur();
    if (SH.shortSource(vd, SH.expected(0, runtime, savedDur))) {
      if (at * 1000 >= vd - 10000) { broken(vd); return; }
      if (P.srcKey && P.tk) SH.mark(P.tk, P.srcKey, vd);
      toast(`This source appears incomplete. It stops at ${fmtTime(vd / 1000)}.`, "warn");
    }
    if (at > 0) { try { vid.currentTime = at; if (stepAt == null) toast("Resumed at " + fmtTime(at)); } catch {} }
  });
  vid.addEventListener("timeupdate", () => {
    const now = Date.now();
    // Every 10 s here; the TV gets one every 2 minutes (the relay has a daily message limit).
    if (now - lastSave >= 10000) save(now - lastRelay >= 120000);
  });
  vid.addEventListener("pause", () => { if (!gone && !vid.ended) save(Date.now() - lastRelay > 5000); });
  vid.addEventListener("ended", () => {
    if (s.phase === "switching") return;
    // A jump to the end with no seek: the file stopped where it last played normally.
    const t = VP.endAt(s, vid.currentTime, vid.duration) * 1000;
    if (SH.incomplete(t, expected())) { broken(t); return; }
    save(true, t); // with the title's length: a cut-off end is not "watched"
  });
  // Going to the background (see onBackground): save here and tell the house. Hidden, pagehide, freeze and the
  // pause iOS adds can all fire together, so the house and the TV get it once.
  S.bgSave = () => { if (!gone) save(Date.now() - lastRelay > 5000); };
  $("#fsBtn", v).addEventListener("click", async () => {
    // iPhone: only the video's own full screen works, and only once the video has loaded.
    if (vid.webkitEnterFullscreen && !document.fullscreenEnabled) {
      const go = () => { try { vid.webkitEnterFullscreen(); } catch {} };
      if (vid.paused) { const p = vid.play(); if (p && p.catch) p.catch(() => {}); }
      if (vid.readyState >= 1) go(); else vid.addEventListener("loadedmetadata", go, { once: true });
      return;
    }
    try {
      if (vid.requestFullscreen) await vid.requestFullscreen();
      else if (vid.webkitRequestFullscreen) vid.webkitRequestFullscreen();
      else if (vid.webkitEnterFullscreen) vid.webkitEnterFullscreen();
      try { await screen.orientation.lock("landscape"); } catch {}
    } catch {
      try { if (vid.webkitEnterFullscreen) vid.webkitEnterFullscreen(); } catch {}
    }
  });
  S.cleanup = () => {
    gone = true;
    clearInterval(stallWatch);
    save(true);
    S.bgSave = null;
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
    vid.pause(); vid.removeAttribute("src"); vid.load();
  };
  load(0);
}

// ---------- Person page ----------
async function renderPerson(v, tok, id) {
  v.innerHTML = `<div class="page"><div class="pp"><div class="ph sk"></div><div class="info"><div class="sk sk-line" style="width:50%;height:32px"></div><div class="sk sk-line" style="width:30%"></div><div class="sk sk-line"></div><div class="sk sk-line" style="width:85%"></div></div></div></div>`;
  let o;
  try { o = await api.person(id); } catch (e) {
    if (tok === routeTok) v.innerHTML = `<div class="notice"><h2>Couldn't load</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  if (tok !== routeTok) return;
  if (o.adult) { v.innerHTML = `<div class="notice"><h2>Not available</h2></div>`; return; }
  document.title = (o.name || "Person") + " | Jarvis";
  const cr = o.combined_credits || {};
  // Their whole catalogue, like the TV's person page (not origin-filtered; adult titles still removed).
  const actingAll = [];
  const seenA = new Set();
  for (const j of cr.cast || []) {
    const t = norm(j, null); if (!t) continue;
    if (t.type === "tv" && /self/i.test(j.character || "") && (j.episode_count || 0) <= 1) continue;
    const k = t.type + ":" + t.id; if (seenA.has(k)) continue; seenA.add(k);
    t.votes = j.vote_count || 0; actingAll.push(t);
  }
  const crewMap = new Map();
  for (const j of cr.crew || []) {
    const t = norm(j, null); if (!t) continue;
    const k = t.type + ":" + t.id;
    if (!crewMap.has(k)) { t.jobs = []; crewMap.set(k, t); }
    const e = crewMap.get(k); if (j.job && !e.jobs.includes(j.job)) e.jobs.push(j.job);
  }
  // Kids: every movie needs a rating request, so only the 60 best-known credits are looked at.
  const allowed = async (l) => (isKids() ? KIDS.filter(l.slice().sort((a, b) => (b.votes || 0) - (a.votes || 0)).slice(0, 60)) : l);
  const acting = await allowed(actingAll), crew = await allowed(Array.from(crewMap.values()));
  if (tok !== routeTok) return;
  const byYear = (a, b) => (b.year || "0000").localeCompare(a.year || "0000");
  acting.sort(byYear); crew.sort(byYear);
  const known = (o.known_for_department === "Acting" ? acting : crew.length ? crew : acting).slice().sort((a, b) => b.votes - a.votes).slice(0, 16);
  const facts = [o.known_for_department, o.birthday ? "Born " + fmtDate(o.birthday) + (o.deathday ? ", died " + fmtDate(o.deathday) : "") : "", o.place_of_birth].filter(Boolean);
  const tabs = [["acting", "Acting", acting], ["crew", "Behind the camera", crew]].filter((x) => x[2].length);
  v.innerHTML = `<div class="page"><div class="pp"><div class="ph">${imgTag(o.profile_path, "w342", o.name)}</div>
    <div class="info"><h1 style="margin-top:0">${esc(o.name)}</h1><div class="muted" style="margin-bottom:10px">${esc(facts.join("  ·  "))}</div>
    ${o.biography ? `<div class="bio clamp" id="bio">${esc(o.biography)}</div><button class="linkbtn" id="bioMore">Read more</button>` : ""}</div></div></div>
    ${known.length ? `<section class="row"><div class="row-h"><h2>Known For</h2></div><button class="arr l" tabindex="-1" aria-label="Scroll left">&#8249;</button><div class="scroller">${known.map(posterCard).join("")}</div><button class="arr r" tabindex="-1" aria-label="Scroll right">&#8250;</button></section>` : ""}
    <div class="page" style="padding-top:0">
      <div class="section-h"><h2>Filmography</h2>${tabs.length > 1 ? `<div class="seg" id="ftabs">${tabs.map((x, i) => `<button class="${i ? "" : "on"}" data-tab="${x[0]}">${x[1]} (${x[2].length})</button>`).join("")}</div>` : ""}</div>
      <div id="filmo"></div></div>`;
  const filmo = $("#filmo", v);
  const card = (t) => { const c = posterCard(t); return t.jobs ? c.replace(/<div class="sub">[^<]*<\/div>/, `<div class="sub">${esc(t.jobs.join(", "))}</div>`) : c; };
  const showTab = (k) => {
    const tb = tabs.find((x) => x[0] === k) || tabs[0];
    filmo.innerHTML = tb ? `<div class="grid">${tb[2].map(card).join("")}</div>` : `<p class="muted">No credits listed.</p>`;
    $$("#ftabs button", v).forEach((b) => b.classList.toggle("on", tb && b.dataset.tab === tb[0]));
  };
  showTab(tabs[0] ? tabs[0][0] : "");
  const ft = $("#ftabs", v); if (ft) ft.addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
  const bm = $("#bioMore", v);
  if (bm) {
    const bio = $("#bio", v);
    requestAnimationFrame(() => { if (bio.scrollHeight <= bio.clientHeight + 4) bm.remove(); });
    bm.addEventListener("click", () => { const c = bio.classList.toggle("clamp"); bm.textContent = c ? "Read more" : "Show less"; });
  }
}

// ---------- My List ----------
async function renderList(v, tok, tab) {
  const L = lists();
  const tabs = [["watchlist", "Watchlist", L.watchlist], ["favorites", "Favorites", L.favorites], ["continue", "Continue Watching", L.cont]];
  if (!tabs.some((x) => x[0] === tab)) tab = "watchlist";
  const cur = tabs.find((x) => x[0] === tab);
  v.innerHTML = `<div class="page"><h1>My List</h1>
    <div class="toolbar"><div class="seg">${tabs.map((x) => `<button class="${x[0] === tab ? "on" : ""}" data-href="#/list?tab=${x[0]}">${x[1]} (${x[2].length})</button>`).join("")}</div>
    ${S.link ? `<button class="btn small" data-act="retry">Refresh from TV</button>` : ""}</div>
    <div id="listWrap">${cur[2].length ? (tab === "continue" ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--ww)),1fr))">${cur[2].slice(0, 6).map(() => `<div class="sk sk-wide" style="width:auto"></div>`).join("")}</div>` : gridSkeleton(Math.min(cur[2].length, 18))) : ""}</div></div>`;
  $$(".seg button", v).forEach((b) => b.addEventListener("click", () => { location.hash = b.dataset.href; }));
  const wrap = $("#listWrap", v);
  if (!S.link && !S.init) { wrap.innerHTML = `<p class="muted">Link your TV to see your lists here. <a href="#/pair" style="color:var(--bright)">How to link</a></p>`; return; }
  if (!cur[2].length) {
    wrap.innerHTML = `<p class="muted">${tab === "watchlist" ? "Nothing in your watchlist yet. Tap + Watchlist on any title." : tab === "favorites" ? "No favorites yet. Add favorites on the TV." : "Nothing to continue. Start something on the TV."}</p>`;
    return;
  }
  let items;
  try { items = await refsToTitles(cur[2], 60); } catch (e) {
    if (tok !== routeTok) return;
    wrap.innerHTML = `<p class="muted">${esc(e.message || "Couldn't load your list.")}</p><button class="btn small" type="button">Try again</button>`;
    $("button", wrap).addEventListener("click", () => renderList(v, tok, tab));
    return;
  }
  if (tok !== routeTok) return;
  wrap.innerHTML = tab === "continue"
    ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--ww)),1fr))">${items.map((t) => contCard(t).replace('class="wcard"', 'class="wcard" style="width:auto"')).join("")}</div>`
    : `<div class="grid">${items.map(posterCard).join("")}</div>`;
}
