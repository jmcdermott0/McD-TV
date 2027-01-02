"use strict";
// Jarvis web app, live.js. Live TV: playlist, sections, guide, Games, odds, the live player and its quality fallback. Owned by the live-tv agent.
// One of the classic scripts that docs/app/index.html loads in order; they share one global scope, as when
// they were a single <script>. Top-level code here may only use what an earlier file or this file defines.
// const BUILD lives in index.html. Change it with: node tools/webtest/bump-build.mjs

// Live TV: your playlist from the TV (m3u_url), loaded by this browser from your provider, or through the
// Jarvis IPTV relays when that fails. Xtream Codes links (.../get.php?username=..&password=..) use the provider's app API
// first, like data/Live.kt; anything else is read as an M3U playlist. A simplified LiveOrganizer
// (data/LiveCatalog.kt) sorts channels into sections. Playlist links and stream URLs carry your
// account details: they are never shown on screen and never logged.
const IPTV_RELAY_URLS = [JARVIS_RELAY + "/iptv", JARVIS_RELAY_FALLBACK + "/iptv"];
/** One IPTV relay call: each relay in turn until one answers 2xx. Returns the last answer when none does. Never logs the link. */
async function iptvRelayFetch(query, opts) {
  let last = null;
  for (const base of IPTV_RELAY_URLS) {
    try {
      const r = await fetch(base + query, opts);
      if (r.ok) return r;
      last = r;
    } catch (e) {
      if (opts && opts.signal && opts.signal.aborted) throw e;
    }
  }
  if (last) return last;
  throw new Error("relay unreachable");
}
const LIVE_NO = "Your provider's channels can't play in a web browser. Live TV works in the Jarvis TV app.";
const HLS_JS = "https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js";
const mixedBlocked = (u) => { try { return location.protocol === "https:" && new URL(u).protocol === "http:"; } catch { return true; } };

const LO = (() => {
  // Section bits.
  const H24 = 1, EVENTS = 2, SPORTS = 4, NEWS = 8, KIDS = 16, MOVIES = 32, MUSIC = 64, LOCAL = 128, ENT = 256;
  /** Upper-case words; '&', '+' and '!' stay inside words ("A&E", "ESPN+", "E!"). */
  const tokens = (upper) => upper.split(/[^\p{L}\p{N}&+!]+/u).filter(Boolean);
  const KW = new Map();
  const add = (bits, ...kws) => kws.forEach((k) => { const key = tokens(k.toUpperCase()).join(" "); KW.set(key, (KW.get(key) || 0) | bits); });
  add(H24, "24/7", "24-7", "247", "24X7");
  add(EVENTS, "PPV", "PAY PER VIEW", "PAY-PER-VIEW", "EVENTS", "LIVE EVENT", "LIVE EVENTS");
  add(SPORTS, "SPORT", "SPORTS", "DEPORTES", "ESPORTES", "SPORTSCENTER", "ESPNEWS", "STADIUM", "OUTDOOR CHANNEL", "CRICKET", "RUGBY", "OLYMPICS", "OLYMPIC",
    "ESPN", "ESPN+", "FS1", "FS2", "FOX SPORTS", "CBS SPORTS", "TNT SPORTS", "NBC SPORTS", "SKY SPORTS", "BT SPORT", "BEIN", "DAZN", "SPORTSNET", "TSN",
    "SUPERSPORT", "EUROSPORT", "BALLY", "BALLY SPORTS", "FANDUEL SPORTS", "MSG", "NESN", "YES NETWORK", "ALTITUDE", "MARQUEE", "ROOT SPORTS",
    "FOX DEPORTES", "ESPN DEPORTES", "MONUMENTAL", "PREMIER SPORTS", "VIAPLAY",
    "NFL", "NCAAF", "REDZONE", "RED ZONE", "SUNDAY TICKET", "COLLEGE FOOTBALL", "CFL", "NFL NETWORK", "GAMEPASS", "XFL", "UFL", "FOOTBALL",
    "SEC", "SEC NETWORK", "BIG TEN", "BIG 10", "BTN", "ACC", "ACC NETWORK", "ACCN", "PAC-12", "PAC 12", "BIG 12", "LONGHORN NETWORK",
    "NBA", "NBA TV", "NCAAB", "WNBA", "BASKETBALL", "MARCH MADNESS", "MLB", "MLB NETWORK", "BASEBALL", "MILB", "NHL", "HOCKEY", "AHL",
    "SOCCER", "PREMIER LEAGUE", "EPL", "LALIGA", "LA LIGA", "SERIE A", "BUNDESLIGA", "LIGUE 1", "MLS", "UEFA", "FIFA", "LIGA MX", "FUTBOL", "FÚTBOL",
    "FUTEBOL", "CHAMPIONS LEAGUE", "EUROPA LEAGUE", "TUDN", "EFL", "SPFL", "EREDIVISIE", "COPA",
    "UFC", "BOXING", "WWE", "MMA", "PFL", "AEW", "BELLATOR", "TOP RANK", "FITE", "WRESTLING", "BKFC",
    "F1", "FORMULA 1", "FORMULA1", "FORMULA ONE", "NASCAR", "INDYCAR", "MOTOGP", "MOTORSPORT", "MOTORSPORTS", "MAVTV", "SPEED",
    "GOLF", "PGA", "LPGA", "LIV GOLF", "GOLF CHANNEL", "TENNIS", "ATP", "WTA", "WIMBLEDON", "TENNIS CHANNEL", "NCAA", "COLLEGE", "ESPNU");
  add(NEWS, "NEWS", "CNN", "HLN", "MSNBC", "FOX NEWS", "FOX BUSINESS", "CNBC", "BLOOMBERG", "NEWSMAX", "NEWSNATION", "WEATHER", "WEATHER CHANNEL",
    "C-SPAN", "CSPAN", "CBSN", "SKY NEWS", "BBC NEWS", "AL JAZEERA", "EURONEWS", "CHEDDAR", "OAN", "LIVENOW", "NOTICIAS", "FRANCE 24", "DW",
    "NBC NEWS NOW", "ABC NEWS LIVE");
  add(KIDS, "KIDS", "KID", "CARTOON", "CARTOONS", "CARTOONITO", "CARTOON NETWORK", "NICK", "NICKELODEON", "NICK JR", "NICKTOONS", "TEENNICK",
    "DISNEY JR", "DISNEY JUNIOR", "DISNEY CHANNEL", "DISNEY XD", "BOOMERANG", "PBS KIDS", "BABY", "BABYTV", "BABY TV", "CBEEBIES", "CBBC",
    "UNIVERSAL KIDS", "INFANTIL", "JUNIOR", "KIDZ", "TOONS");
  add(MOVIES, "MOVIE", "MOVIES", "CINEMA", "CINE", "HBO", "SHOWTIME", "STARZ", "CINEMAX", "MGM+", "MGM", "EPIX", "TCM", "HALLMARK MOVIES", "FLIX",
    "FILM", "FILMS", "MOVIEPLEX", "ENCORE", "FXM", "SONY MOVIES", "THRILLER", "ACTION MAX");
  add(MUSIC, "MUSIC", "MTV", "MTV2", "MTV LIVE", "VH1", "BET JAMS", "BET SOUL", "CMT", "MUSIC CHOICE", "REVOLT", "STINGRAY", "VEVO", "RADIO", "AXS TV", "HITS");
  add(LOCAL, "LOCAL", "LOCALS", "ABC", "NBC", "CBS", "FOX", "PBS", "CW", "THE CW", "MY NETWORK", "MYNETWORKTV", "AFFILIATE", "AFFILIATES", "TELEMUNDO", "UNIVISION", "ION");
  add(ENT, "AMC", "FX", "FXX", "TBS", "TNT", "USA", "USA NETWORK", "BRAVO", "A&E", "HGTV", "FOOD", "FOOD NETWORK", "TLC", "DISCOVERY", "HISTORY", "SYFY",
    "E!", "LIFETIME", "OWN", "OXYGEN", "PARAMOUNT", "PARAMOUNT NETWORK", "COMEDY CENTRAL", "FREEFORM", "NAT GEO", "NATIONAL GEOGRAPHIC", "ANIMAL PLANET",
    "TRAVEL", "TRAVEL CHANNEL", "INVESTIGATION DISCOVERY", "BET", "VICE", "IFC", "SUNDANCE", "REELZ", "TV LAND", "WE TV", "GSN", "POP", "OVATION",
    "COOKING CHANNEL", "DIY", "SCIENCE", "AHC", "DESTINATION AMERICA", "GAME SHOW", "COMEDY", "REALITY", "DRAMA", "ENTERTAINMENT", "CLASSIC TV", "SITCOM", "SITCOMS");

  function keywordBits(text) {
    const w = tokens(text.toUpperCase());
    let bits = 0;
    for (let i = 0; i < w.length; i++) {
      const t = w[i];
      bits |= KW.get(t) || 0;
      // Variants: trailing digits or +/! dropped ("ESPN2", "ABC7", "ESPN+") when letters remain.
      const trimmed = t.replace(/[+!]+$/, "").replace(/\d+$/, "");
      if (trimmed && trimmed !== t && /\p{L}/u.test(trimmed)) bits |= KW.get(trimmed) || 0;
      if (i + 1 < w.length) {
        const two = t + " " + w[i + 1];
        bits |= KW.get(two) || 0;
        if (i + 2 < w.length) bits |= KW.get(two + " " + w[i + 2]) || 0;
      }
    }
    return bits;
  }

  // Country prefixes ("US| …", "[UK] …", "CA: …"): anything not US is International.
  const COUNTRY = {};
  const reg = (name, ...codes) => codes.forEach((c) => { COUNTRY[c] = name; });
  reg("US", "US", "USA"); reg("UK", "UK", "GB", "EN", "ENGLAND"); reg("Canada", "CA", "CAN", "CANADA");
  reg("Latino", "LATINO", "LATIN", "LATAM", "LAT", "MX", "MEX", "MEXICO", "ES", "ESP", "SPAIN", "SPANISH", "ESPAÑOL", "ESPANOL");
  reg("France", "FR", "FRA", "FRANCE", "FRENCH"); reg("Germany", "DE", "GER", "GERMANY", "GERMAN", "DEU"); reg("Italy", "IT", "ITA", "ITALY", "ITALIA");
  reg("India", "IN", "IND", "INDIA", "HINDI", "PUNJABI", "DESI"); reg("Arabic", "AR", "ARA", "ARAB", "ARABIC");
  reg("Portuguese", "PT", "POR", "PORTUGAL", "BR", "BRA", "BRAZIL", "BRASIL"); reg("Netherlands", "NL", "NED", "DUTCH"); reg("Poland", "PL", "POL", "POLAND");
  reg("Turkey", "TR", "TUR", "TURKEY", "TURKISH"); reg("Russia", "RU", "RUS", "RUSSIA"); reg("Greece", "GR", "GRE", "GREECE");
  reg("Australia", "AU", "AUS", "AUSTRALIA"); reg("Ireland", "IE", "IRE", "IRELAND", "IRISH"); reg("Philippines", "PH", "PHI", "FILIPINO", "PINOY");
  reg("Pakistan", "PK", "PAK", "PAKISTAN"); reg("Africa", "AF", "AFR", "AFRICA", "AFRICAN"); reg("Caribbean", "CARIB", "CARIBBEAN");
  reg("Balkans", "EX-YU", "EXYU", "YU", "BALKAN", "BALKANS"); reg("Nordic", "SE", "SWE", "NO", "NOR", "DK", "DEN", "FI", "FIN", "NORDIC", "SCANDINAVIA");
  reg("Korea", "KR", "KOR", "KOREA", "KOREAN"); reg("Japan", "JP", "JPN", "JAPAN"); reg("China", "CN", "CHN", "CHINA", "CHINESE"); reg("Asia", "ASIA", "ASIAN");
  reg("Albania", "AL", "ALB", "ALBANIA"); reg("Romania", "RO", "ROM", "ROMANIA"); reg("Iran", "IR", "IRAN", "PERSIAN", "FARSI"); reg("Vietnam", "VN", "VIET");
  // The rest of the TV's list (data/LiveCatalog.kt), so both apps file a channel under the same country.
  reg("New Zealand", "NZ"); reg("Belgium", "BE", "BEL"); reg("Switzerland", "CH", "SUI"); reg("Austria", "AT", "AUT"); reg("Hungary", "HU", "HUN");
  reg("Czech & Slovak", "CZ", "SK", "CZE"); reg("Israel", "IL", "ISR", "ISRAEL"); reg("Kurdish", "KU", "KURD", "KURDISH"); reg("Thailand", "TH", "THAI");
  reg("Africa", "NG", "ZA"); reg("Caribbean", "JM");
  // Name prefixes from mixed sports groups ("8K| SPORT ON AIR": "BG: DIEMA SPORT 1", "HR: MAX SPORT 1", "FL: V SPORT GOLF").
  const NAME_COUNTRY = { BG: "Bulgaria", BH: "Balkans", BA: "Balkans", HR: "Balkans", SI: "Balkans", SR: "Balkans", RS: "Balkans", ME: "Balkans", MK: "Balkans",
    LV: "Baltics", LT: "Baltics", EE: "Baltics", CL: "Latino", FL: "Nordic" };
  const PROVIDERS = new Set(["AT&T", "ATT", "PRIME", "AMAZON", "TUBI", "PLUTO", "PLUTO TV", "PLUTOTV", "SLING", "DIRECTV", "DTV", "ROKU", "SAMSUNG",
    "SAMSUNG TV PLUS", "XUMO", "PEACOCK", "FUBO", "FUBOTV", "HULU", "PHILO", "DISH", "SPECTRUM", "VERIZON", "FIOS", "XFINITY", "YOUTUBE TV", "YTTV",
    "VIZIO", "PLEX", "STIRR", "DISTRO", "FREEVEE", "LG", "TVE", "VIP", "FAST"]);
  const PREFIX = /^\s*[|[(]?\s*([\p{L}&][\p{L}&+\- ]{0,15}?)\s*(?:[|:\])]|-\s)\s*/u;
  function prefixToken(s) { const m = PREFIX.exec(s); return m ? { tok: m[1].trim().toUpperCase(), end: m[0].length } : null; }
  function country(group, name) {
    const g = prefixToken(group); if (g && COUNTRY[g.tok]) return COUNTRY[g.tok];
    for (const t of tokens(group.toUpperCase())) if ((t.length >= 5 || t === "UK") && COUNTRY[t]) return COUNTRY[t];
    const n = prefixToken(name); if (n && COUNTRY[n.tok]) return COUNTRY[n.tok];
    // Codes trusted only as a name prefix, and not when the group carries the same tag ("HR| HORSE RACING" / "HR: ATG LIVE").
    if (n && NAME_COUNTRY[n.tok] && !(g && g.tok === n.tok)) return NAME_COUNTRY[n.tok];
    return "";
  }
  const CALL_SIGN = /(?:^|[^A-Z0-9])(?:[KW][A-Z]{2,3}(?:-(?:TV|DT|CD|LD)\d?|\s?\d{1,2})(?![A-Z0-9])|\([KW][A-Z]{2,3}\))/;
  const domestic = (c) => c === "US" || c === "";
  // Huntsville stations (same call signs as LV's HOME_RE): "WHNT News 19" is Local, not News.
  const HOME_SIGN = /(?:^|[^a-z0-9])(?:whnt|waay|waff|wzdx|whdf)(?:-?(?:tv|dt|cd|ld)?\d{0,2})?(?![a-z0-9])/;
  /** The TV's section (LiveOrganizer.sectionFor): Events & PPV and Music apart, "Other" when nothing fits. */
  function sectionTV(group, name) {
    const c = country(group, name);
    const bits = keywordBits(group + " " + name);
    if (bits & H24) return "24/7";
    if (bits & EVENTS) return "Events & PPV";
    if (bits & SPORTS) return "Sports";
    if (HOME_SIGN.test(String(name || "").toLowerCase())) return "Local";
    if (bits & NEWS) return "News";
    if (bits & KIDS) return "Kids";
    if (bits & MOVIES) return "Movies";
    if (bits & MUSIC) return "Music";
    if (domestic(c) && ((bits & LOCAL) || CALL_SIGN.test(name.toUpperCase()))) return "Local";
    if (!domestic(c)) return "International";
    if ((bits & ENT) || c === "US") return "Entertainment";
    return "Other";
  }
  /** The web app's own sections: events count as Sports, music as Entertainment. */
  function section(group, name) {
    const s = sectionTV(group, name);
    return s === "Events & PPV" ? "Sports" : s === "Music" ? "Entertainment" : s === "Other" ? "" : s;
  }
  function stripPrefixes(s) {
    let t = s.trim();
    for (let i = 0; i < 3; i++) {
      const p = prefixToken(t); if (!p) return t;
      if (COUNTRY[p.tok] || PROVIDERS.has(p.tok)) t = t.slice(p.end).trim(); else return t;
    }
    return t;
  }
  const FANCY = /[ɐ-˿ᴀ-ᶿ⁰-₟ⱼⱽꟸꟹ]+/g;
  const QUALITY = /(^|[^\p{L}\p{N}])(?:RAW|\d{2,3}\s?FPS|FHD|UHD|HD|SD|HQ|4K|8K|2160P|1080P|1080I|720P|480P|HEVC|H\.?26[45]|X26[45]|HDR10\+?|HDR|BACKUP|MULTI-?AUDIO)(?![\p{L}\p{N}])/giu;
  /** Display name: "US| ESPN FHD" -> "ESPN". Never empty. */
  function cleanName(raw) {
    const original = String(raw || "").trim();
    let t = stripPrefixes(original).replace(FANCY, " ").replace(QUALITY, "$1 ").replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, " ").replace(/\s{2,}/g, " ");
    t = t.replace(/^[\s|:;,./\\\-–•·*#=_~★☆●◉►▶>]+/, "").replace(/[\s|:;,./\\\-–•·*#=_~★☆●◉◄<([]+$/, "").trim();
    return t || original || "Channel";
  }
  const DECO = "#=-*★☆_~▬═━─•●";
  function looksLikeSeparator(t) {
    if (!t) return true;
    if (t.length >= 3 && ((DECO.includes(t[0]) && t[1] === t[0] && t[2] === t[0]) || (DECO.includes(t[t.length - 1]) && t[t.length - 2] === t[t.length - 1] && t[t.length - 3] === t[t.length - 1]))) return true;
    if (t.length >= 5 && t.startsWith("##") && t.endsWith("##")) return true; // "## ENTERTAINMENT ##"
    const alnum = (t.match(/[\p{L}\p{N}]/gu) || []).length;
    return alnum === 0 || alnum * 10 < t.length * 4;
  }
  const isSeparator = (name) => { const t = String(name || "").trim(); return looksLikeSeparator(t) || looksLikeSeparator(stripPrefixes(t)); };
  return { section, sectionTV, cleanName, isSeparator, country };
})();

// >>> LiveHome (pure; tools/webtest/livehome-test.mjs runs it, the TV's data/LiveHome.kt follows the same rules)
// Live TV's default view, "what's on for J": one tile per network (every HD, SD, 4K, East, West, backup, mirror
// and local-affiliate feed sits behind its network and is picked at play time), and rows built from the guide:
// My Teams, Live Games (NFL, college football, MLB, NHL, NBA only), History & Docs, Military, Cyber/AI/Tech and
// Primetime Entertainment (curated networks). Everything else waits behind "All Channels". Classification
// comes from who the channel is (the network catalog below) and what the guide says is on, not from the
// provider's group names.
const LH = (() => {
  // id|label|kind|tags|keys. Keys are network keys (nkey below). Same text as LiveHome.CATALOG on the TV.
  const CATALOG = `
abc|ABC|local|prime|ABC
cbs|CBS|local|prime|CBS
nbc|NBC|local|prime|NBC
fox|FOX|local|prime|FOX
cw|The CW|local|prime|CW,THE CW
pbs|PBS|local|docs,tech|PBS
ion|ION|local||ION
amc|AMC|ent|prime|AMC
fx|FX|ent|prime|FX
fxx|FXX|ent|prime|FXX
tnt|TNT|ent|prime|TNT
tbs|TBS|ent|prime|TBS
usa|USA Network|ent|prime|USA
bravo|Bravo|ent|prime|BRAVO
ae|A&E|ent|prime|A&E,A AND E,AE
hgtv|HGTV|ent|prime|HGTV
food|Food Network|ent|prime|FOOD
tlc|TLC|ent|prime|TLC
paramount|Paramount Network|ent|prime|PARAMOUNT,SPIKE
comedy|Comedy Central|ent|prime,comedy|COMEDY CENTRAL
syfy|Syfy|ent|prime|SYFY,SCI FI
discovery|Discovery|docs|prime,docs|DISCOVERY
history|History|docs|prime,docs,military|HISTORY
natgeo|National Geographic|docs|prime,docs|NATIONAL GEOGRAPHIC,NAT GEO
hallmark|Hallmark Channel|ent|prime|HALLMARK
lifetime|Lifetime|ent|prime|LIFETIME
freeform|Freeform|ent|prime|FREEFORM
trutv|truTV|ent|prime|TRUTV,TRU
tvland|TV Land|ent|prime,comedy|TV LAND
e|E!|ent|prime|E!,E! ENTERTAINMENT
bet|BET|ent|prime|BET
hbo|HBO|movies|prime|HBO
showtime|Showtime|movies|prime|SHOWTIME
starz|Starz|movies|prime|STARZ
own|OWN|ent||OWN
we|WE tv|ent||WE
ifc|IFC|ent||IFC
sundance|Sundance TV|ent||SUNDANCE
magnolia|Magnolia Network|ent||MAGNOLIA,DIY
oxygen|Oxygen|ent||OXYGEN
id|Investigation Discovery|ent||INVESTIGATION DISCOVERY,ID,ID INVESTIGATION DISCOVERY
ahc|American Heroes Channel|docs|docs,military|AMERICAN HEROES,AHC,AMERICA HEROES
mhc|Military History Channel|docs|docs,military|MILITARY HISTORY
smithsonian|Smithsonian Channel|docs|docs,military|SMITHSONIAN
science|Science Channel|docs|docs,tech|SCIENCE,DISCOVERY SCIENCE
natgeowild|Nat Geo Wild|docs|docs|NAT GEO WILD,NATIONAL GEOGRAPHIC WILD
animalplanet|Animal Planet|docs|docs|ANIMAL PLANET
vice|Vice|docs|docs|VICE,VICELAND
curiosity|CuriosityStream|docs|docs,tech|CURIOSITYSTREAM,CURIOSITY
cnn|CNN|news||CNN
foxnews|Fox News|news||FOX NEWS
msnbc|MSNBC|news||MSNBC,MS NOW,NBC MS NOW
cnbc|CNBC|news|tech|CNBC
bloomberg|Bloomberg TV|news|tech|BLOOMBERG
espn|ESPN|sports||ESPN,ESPN USA
espn2|ESPN2|sports||ESPN2,ESPN 2
espnu|ESPNU|sports||ESPNU,ESPN U
secn|SEC Network|sports||SEC
accn|ACC Network|sports||ACC
btn|Big Ten Network|sports||BIG TEN,BTN,BIG 10
cbssn|CBS Sports Network|sports||CBS SPORTS,CBSSN,CBS SPORTS USA
fs1|FS1|sports||FS1,FOX SPORTS 1
fs2|FS2|sports||FS2,FOX SPORTS 2
nfln|NFL Network|sports||NFL,NFL NET,NFLN
redzone|NFL RedZone|sports||NFL REDZONE,REDZONE,NFL RED ZONE,RED ZONE
mlbn|MLB Network|sports||MLB,MLBN,MLB NET
nhln|NHL Network|sports||NHL,NHLN,NHL NET
nbatv|NBA TV|sports||NBA,NBATV
golf|Golf Channel|sports||GOLF
nbcsp|NBC Sports Philadelphia|sports||NBC SPORTS PHILADELPHIA,NBCSP,NBC SPORTS PHILADELFIA,CSN PHILADELPHIA
nbcspp|NBC Sports Philadelphia Plus|sports||NBC SPORTS PHILADELPHIA PLUS,NBCSP+,CSN PHILADELPHIA PLUS
telemundo|Telemundo|local||TELEMUNDO
univision|Univision|local||UNIVISION
mynet|MyNetworkTV|local||MYNETWORKTV
amcplus|AMC+|ent||AMC PLUS,AMC+
amcthrillers|AMC Thrillers|movies||AMC THRILLERS
antenna|Antenna TV|ent||ANTENNA
aspire|Aspire|ent||ASPIRE
awe|AWE|ent||AWE,A WEALTH OF ENTERTAINMENT,A WEALTH OF ENTERTAINMENT AWE
afv|AFV|ent||AFV,AFV FAMILY
abtv|Angels Broadcast Television|ent||ANGELS BROADCAST TELEVISION,ANGELS BROADCAST TELEVISION ABTV
antena3|Antena 3 Internacional|ent||ANTENA 3 INTERNACIONAL
bbcamerica|BBC America|ent||BBC AMERICA
bether|BET Her|ent||BET HER
betgospel|BET Gospel|ent||BET GOSPEL
betjams|BET Jams|music||BET JAMS
betsoul|BET Soul|music||BET SOUL
bigbrother|Big Brother Live Feeds|ent||BIG BROTHER,BIG BROTHER QUAD VIEW
bounce|Bounce TV|ent||BOUNCE
bouncexl|Bounce XL|ent||BOUNCE XL
buzzr|Buzzr|ent||BUZZR
byutv|BYUtv|ent||BYU,BYUTV
catchy|Catchy Comedy|ent|comedy|CATCHY COMEDY
charge|Charge!|ent||CHARGE!
circle|Circle|ent||CIRCLE
cleo|Cleo TV|ent||CLEO
cnc3|CNC3 Trinidad|ent||CNC 3 TRINIDAD,CNC3
comedytv|Comedy.TV|ent|comedy|COMEDY
comet|Comet|ent||COMET
cooking|Cooking Channel|ent||COOKING
courttv|Court TV|ent||COURT
cozi|Cozi TV|ent||COZI
crimeinv|Crime & Investigation|ent||CRIME & INVESTIGATION
dabl|Dabl|ent||DABL
daystar|Daystar|ent||DAYSTAR
destamerica|Destination America|docs||DESTINATION AMERICA
discfamily|Discovery Family|kids||DISCOVERY FAMILY
disclife|Discovery Life|docs||DISCOVERY LIFE
dogtv|DOGTV|ent||DOG,DOGTV
elrey|El Rey Network|ent||EL REY
ewtn|EWTN|ent||EWTN,EWTN CATHOLIC
fashionone|Fashion One|ent||FASHION ONE
fetv|FETV|ent||FETV
foxsoul|Fox Soul|ent||FOX SOUL
fxm|FXM|movies||FXM,FX MOVIES
fyi|FYI|ent||FYI
gameshowcentral|Game Show Central|ent||GAME SHOW CENTRAL
gametv|Game TV|ent||GAME
gettv|getTV|ent||GET,GETTV
gaf|Great American Family|ent||GREAT AMERICAN FAMILY,GREAT AMERICAN COUNTRY
gafl|Great American Faith & Living|ent||GREAT AMERICAN FAITH & LIVING
grit|Grit|ent||GRIT
gsn|Game Show Network|ent||GSN,GAME SHOW
hallmarkfamily|Hallmark Family|ent||HALLMARK FAMILY,HALLMARK DRAMA
hallmarkmystery|Hallmark Mystery|ent||HALLMARK MYSTERY,HALLMARK MOVIES MYSTERIES,HALLMARK M & M
heroesicons|Heroes & Icons|ent||HEROES & ICONS
hope|Hope Channel|ent||HOPE
hsn|HSN|ent||HSN
infowars|Infowars|news||INFOWARS
blaze|BlazeTV|news||BLAZE,BLAZETV
insp|INSP|ent||INSP
ionmystery|ION Mystery|ent||ION MYSTERY
ionplus|ION Plus|ent||ION PLUS
jewelry|Jewelry TV|ent||JEWELRY
justicecentral|Justice Central|ent||JUSTICE CENTRAL
laff|Laff|ent|comedy|LAFF
pasiones|Pasiones|ent||PASIONES,LATIN PASIONES
lawcrime|Law & Crime|ent||LAW & CRIME
lmn|Lifetime Movies|movies||LMN,LIFETIME MOVIE,LIFETIME MOVIES
lrw|Lifetime Real Women|ent||LIFETIME REAL WOMEN
localnow|Local Now|news||LOCAL NOW
logo|Logo|ent||LOGO
mega|Mega TV|ent||MEGA
metv|MeTV|ent||METV,ME
metvtoons|MeTV Toons|kids||METV TOONS
motortrend|MotorTrend|ent||MOTORTREND
mtv|MTV|music||MTV
mtv2|MTV2|music||MTV2,MTV 2
mtvlive|MTV Live|music||MTV LIVE
cmt|CMT|music||CMT
vh1|VH1|music||VH1,VH 1
fuse|Fuse|music||FUSE,FUSE MUSIC
revolt|Revolt|music||REVOLT
axs|AXS TV|music||AXS,AXS TV NOW
ovation|Ovation|ent||OVATION
pixl|PixL|movies||PIXL
pop|Pop TV|ent||POP
qvc|QVC|ent||QVC,QVC 2
shoplc|Shop LC|ent||SHOP LC
rav|Real America's Voice|news||REAL AMERICA S VOICE
reelz|Reelz|ent||REELZ,REELZ FAMUS
retrotv|Retro TV|ent||RETRO
rfdtv|RFD-TV|ent||RFD
tastemade|Tastemade|ent||TASTEMADE
tbn|TBN|ent||TBN
tcm|TCM|movies||TCM,TURNER CLASSIC MOVIES
victory|The Victory Channel|ent||VICTORY,THE VICTORY
travel|Travel Channel|ent||TRAVEL
tvone|TV One|ent||TV ONE
uptv|UPtv|ent||UP,UPTV
starttv|Start TV|ent||START
zeetv|Zee TV|ent||ZEE
sonymovie|Sony Movie Channel|movies||SONY MOVIE
tmc|The Movie Channel|movies||THE MOVIE,TMC
hdnetmovies|HDNet Movies|movies||NET MOVIES,HDNET MOVIES
cinemax|Cinemax|movies||CINEMAX
mgmplus|MGM+|movies||MGM+,MGM,EPIX
cinesony|Cine Sony|movies||CINE SONY
cineclub|Cine Club|movies||CINE CLUB
cinemadinamita|Cinema Dinamita|movies||CINEMA DINAMITA
weather|The Weather Channel|news||THE WEATHER,WEATHER
foxweather|Fox Weather|news||FOX WEATHER
foxbusiness|Fox Business|news||FOX BUSINESS
hln|HLN|news||HLN
abcnews|ABC News Live|news||ABC NEWS,ABC NEWS LIVE,ABC NEWS 2,ABC NEWS INTERNATIONAL
cbsnews|CBS News 24/7|news||CBS NEWS,CBSN
nbcnewsnow|NBC News Now|news||NBC NEWS NOW
newsnation|NewsNation|news||NEWS NATION,NEWSNATION,WGN AMERICA
newsmax|Newsmax|news||NEWSMAX
newsy|Newsy|news||NEWSY,NEWS Y
oan|One America News|news||OAN,ONE AMERICA NEWS,ONE AMERICAN NEWS
necn|NECN|news||NECN,NBC NEW ENGLAND CABLE NEWS,NBC NEW ENGLAND CABLE NEWS NECN
cheddar|Cheddar News|news||CHEDDAR,CHEDDAR NEWS,CHEDDAR BUSINESS
cnbcworld|CNBC World|news||CNBC WORLD
cspan|C-SPAN|news||C SPAN,C SPAN 1
cspan2|C-SPAN2|news||C SPAN 2
cspan3|C-SPAN3|news||C SPAN 3
bbcnews|BBC News|news||BBC NEWS,BBC WORLD NEWS
aljazeera|Al Jazeera English|news||AL JAZEERA,AL JAZEERA ENGLISH
euronews|Euronews|news||EURONEWS
trtworld|TRT World|news||TRT WORLD
rtnews|RT|news||RT,RT NEWS
rtdoc|RT Documentary|docs||RT DOCUMENTARY
thefirst|The First|news||THE FIRST
cartoon|Cartoon Network|kids||CARTOON
adultswim|Adult Swim|kids||ADULT SWIM
boomerang|Boomerang|kids||BOOMERANG
disney|Disney Channel|kids||DISNEY
disneyjr|Disney Junior|kids||DISNEY JR,DISNEY JUNIOR
disneyxd|Disney XD|kids||DISNEY XD
nick|Nickelodeon|kids||NICKELODEON,NICK
nickjr|Nick Jr.|kids||NICK JR
nicktoons|Nicktoons|kids||NICKTOONS,NICK TOONS
teennick|TeenNick|kids||TEENNICK,TEEN NICK
pbskids|PBS Kids|kids||PBS KIDS
babyfirst|BabyFirst|kids||BABYFIRST,BABY FIRST
babytv|BabyTV|kids||BABYTV,BABY
threeabnkids|3ABN Kids|kids||3ABN KIDS
espnews|ESPNews|sports||ESPNEWS,ESPN NEWS
nbcsn|NBCSN|sports||NBC SPORTS,NBCSN
nbcsportsnow|NBC Sports Now|sports||NBC SPORTS NOW
foxdeportes|Fox Deportes|sports||FOX DEPORTES,FOX SPORTS DEPORTES
foxsoccer|Fox Soccer Plus|sports||FOX SOCCER PLUS,FOX SPORTS SOCCER
cbsgolazo|CBS Sports Golazo|sports||CBS SPORTS GOLAZO,CBS SPORTS GALAZO
bein|beIN Sports|sports||BEIN,BEIN SPORTS
eleven|Eleven Sports|sports||ELEVEN,ELEVEN SPORTS,ELEVEN SPORTS 1
tudn|TUDN|sports||TUDN,TUDN ZONA
goltv|GolTV|sports||GOL,GOLTV
tennis|Tennis Channel|sports||TENNIS
sstennis|SuperSport Tennis|sports||SUPERSPORT TENNIS
premierleague|Premier League TV|sports||PREMIER LEAGUE
willow|Willow|sports||WILLOW,WILLOW CRICKET
willowxtra|Willow Xtra|sports||WILLOW CRICKET EXTRA,WILLOW XTRA
f1channel|F1 Channel|sports||FORMULA 1,FORMULA 1 CHANNEL FM1TV
motoamerica|MotoAmerica TV|sports||MOTO AMERICA
mavtv|MAVTV|sports||MAV,MAVTV
redbull|Red Bull TV|sports||RED BULL
ufc|UFC Fight Pass|sports||UFC
wwe|WWE|sports||WWE
fightnet|Fight Network|sports||FIGHT
boxingtv|Boxing TV|sports||BOXING
billiard|Billiard TV|sports||BILLIARD
padel|Padeltime TV|sports||PADELTIME
pickleball|Pickleball TV|sports||PICKLEBALL,PICKLEBALL PBTV
mlbstrikezone|MLB Strike Zone|sports||MLB STRIKE ZONE
stadium|Stadium|sports||STADIUM
stadium1|Stadium 1|sports||STADIUM 1
stadium2|Stadium 2|sports||STADIUM 2
stadium3|Stadium 3|sports||STADIUM 3
fubosports|Fubo Sports|sports||FUBO SPORTS
fantasysports|Fantasy Sports Network|sports||FANTASY SPORTS
ginx|GINX Esports|sports||GINX ESPORTS
yahoosports|Yahoo Sports|sports||YAHOO SPORTS
afn|AFN Sports|sports||AFN SPORT,AFN SPORTS
cowboy|The Cowboy Channel|sports||COWBOY
outdoor|Outdoor Channel|sports||OUTDOOR
outside|Outside TV|sports||OUTSIDE
pursuit|Pursuit Channel|sports||PURSUIT
sportsman|Sportsman Channel|sports||SPORTSMAN
wfn|World Fishing Network|sports||WORLD FISHING
wired2fish|Wired2Fish|sports||WIRED2FISH
tvg|TVG|sports||TVG,TVG 2,TVG NETWORK 2
fanduel|FanDuel TV|sports||FANDUEL
`;
  const NET = new Map(), BY_KEY = new Map(), ORDER = [];
  for (const line of CATALOG.trim().split("\n")) {
    const [id, label, kind, tags, keys] = line.split("|");
    const n = { id, label, kind, tags: new Set(tags ? tags.split(",") : []), keys: keys.split(","), rank: ORDER.length };
    NET.set(id, n); ORDER.push(n);
    for (const k of n.keys) BY_KEY.set(k, n);
  }
  // Broadcast networks, Philadelphia stations and the family names of event and free channels.
  const BROADCAST = /(?:^| )(ABC|CBS|NBC|FOX|CW|PBS)(?=\d{0,2}(?: |$))/;
  const NOT_AFFILIATE = /\b(?:NEWS|SPORTS?|BUSINESS|DEPORTES|WEATHER|KIDS|FAMILY|LIFE|SOUL|MOVIES|CLASSIC|PLUS|NOW|LIVE|REALITY|DRAMA|MYSTERY|COMEDY|SOCCER|NATION|EXTRA|COLLEGE|LATINO|ESPANOL|24 7)\b/;
  const PHILLY = { WPVI: "abc", KYW: "cbs", WCAU: "nbc", WTXF: "fox", WPSG: "cw", WHYY: "pbs" };
  const HOME = { WHNT: "cbs", WAAY: "abc", WAFF: "nbc", WZDX: "fox", WHDF: "cw", WHIQ: "pbs" };
  const FAST = ["PLUTO TV", "PLUTO", "TUBI", "SAMSUNG TV PLUS", "XUMO", "ROKU", "PLEX", "FREEVEE", "VIZIO", "LG CHANNELS", "STIRR", "DISTRO", "FAST"];
  const FAST_RE = new RegExp("^\\s*[|\\[(]?\\s*(?:US\\s*[|:]\\s*)?(" + FAST.join("|") + ")\\s*[|:\\])]", "i");
  const EVENT_RE = /^(NFL SUNDAY TICKET|NBA LEAGUE PASS|NHL CENTER ICE|MLB EXTRA INNINGS|ESPN EVENTS|ESPN\+|NFL|NCAAF|NCAAB|NBA|NHL|MLB|WNBA|MLS|PEACOCK|PARAMOUNT\+|DAZN|FLOSPORTS|B1G\+|SEC\+|ACCNX|VICTORY\+|PPV|UFC)\s*(?:EVENTS?\s*)?#?\s*(\d{1,3})(?!\d)\s*(?:$|[:|\-–])/i;
  const SUFFIX_TAG = /\s*(?:[([]\s*(?:HULU|PHILO|SLING|FUBO|DTV|DIRECTV|AT&T|ATT|YTTV|YOUTUBE TV|PLUTO|TUBI|XUMO|ROKU|PLEX|VIZIO|STIRR|US|USA|COPY|ALT)\s*[)\]]|\s[|\-–]\s*(?:HULU|PHILO|SLING|FUBO|DTV|DIRECTV|AT&T|YTTV))\s*$/i;
  // Lineup and league tags some playlists put before the name ("TV: A&E", "RK: 48 HOURS", "MLB: MLB NETWORK", "(GT) MSG").
  const NAME_TAG = /^\s*(?:(?:TV|RK|ROKU|PRIME|NF|NETFLIX|AT&T|ATT|NBA|MLB|NHL|WNBA|HR|RX|4K|8K)\s*:\s*|\(\s*[A-Z]{2,3}\s*\)\s+)/i;
  // Small raised letters and digits providers put in names and groups ("ᴿᴬᵂ", "⁶⁰ᶠᵖˢ", "³⁸⁴⁰ᴾ").
  const RAISED = /[ɐ-˿ᴀ-ᶿ⁰-₟ⱼⱽꟸꟹ¹²³]+/g;
  // A provider group, plain: "US| FLO ⱽᴵᴾ PPV" -> "FLO VIP PPV", "US| AT&T ᴿᴬᵂ ⁶⁰ᶠᵖˢ" -> "AT&T", "US| MILB PPV ⁽ᴮᴷ⁾" -> "MILB PPV".
  const GROUP_TAGS = /(^|[^\p{L}\p{N}])(?:RAW|\d{2,3}\s?FPS|FHD|UHD|HD|SD|4K|8K|3840P|2160P|1080P|BK)(?![\p{L}\p{N}])/giu;
  function plainGroup(group) {
    let g = String(group || "").replace(/ⱽᴵᴾ/g, " VIP ").replace(RAISED, " ").replace(/[\p{So}\p{Cf}\uFE00-\uFE0F]/gu, " ").replace(/^\s*[|[(]?\s*(?:US|USA|8K|4K|RX|HR)\s*[|:\])]\s*/i, "");
    g = g.replace(GROUP_TAGS, "$1 ").replace(/[()[\]/|]+/g, " ").replace(/\s{2,}/g, " ").trim().toUpperCase();
    return g;
  }
  // Event and pay-per-view groups ("FLO VIP PPV", "ESPN+ PPV", "MLB TEAM PPV", "NFL REPLAY"): a folder per provider.
  const EVENT_GROUP = /(?:^| )(?:PPV|EVENTS?|REPLAY)(?: |$)/;
  // Streaming lineups ("AT&T", "ROKU", "PRIME", "NETFLIX ON AIR", "DISNEY+ NETWORK"): a folder per service for the
  // channels that are not a catalog network.
  const SERVICE_GROUP = /^(AT&T|ATT|ROKU|TV|PRIME|NETFLIX|PEACOCK|DISNEY\+|PARAMOUNT\+|HBO MAX|HULU|SPECTRUM)(?: (?:NETWORK|ON AIR|ORIGINALS?|CITY))?$/;
  const SERVICE_LABEL = { "AT&T": "AT&T", ATT: "AT&T", ROKU: "Roku", TV: "US TV", PRIME: "Prime Video", NETFLIX: "Netflix", PEACOCK: "Peacock", "DISNEY+": "Disney+", "PARAMOUNT+": "Paramount+", "HBO MAX": "HBO Max", HULU: "Hulu", SPECTRUM: "Spectrum" };
  // Regional sports networks, old and new names ("FOX SPORTS DETROIT", "CSN BOSTON", "MSG ZONE1", "PAC 12 OREGON"): one folder.
  const RSN = /^(?:FOX SPORTS (?!1(?: |$)|2(?: |$)|ONE|RACING|SOCCER|DEPORTES|NEWS)|NBC SPORTS (?!NETWORK|NOW|NEWS)|CSN |AT&T SPORTSNET|ROOT SPORTS|FANDUEL (?:SPORTS|MIDWEST)|BALLY SPORTS|SPECTRUM SPORTSNET|SPORTSNET (?:LA|NEW YORK|PITTSBURGH)|SNY(?: |$)|MSG|NESN|YES(?: |$)|MARQUEE|MONUMENTAL|ALTITUDE|MASN|MASSN|SPACE CITY|CHICAGO SPORTS|PAC 12 )/;
  // Premium movie channels beyond the main one ("HBO ZONE", "STARZ ENCORE WESTERNS", "MOREMAX"): a folder per brand.
  const PREMIUM = /^(STARZ ENCORE|ENCORE|HBO|CINEMAX|MOREMAX|OUTERMAX|MOVIEMAX|THRILLERMAX|ACTION MAX|5 STARMAX|SHOWTIME|STARZ|EPIX|MGM|SCREENPIX|MOVIEPLEX|INDIEPLEX|RETROPLEX)(?: |$)/;
  const PREMIUM_LABEL = { "STARZ ENCORE": "Starz Encore", ENCORE: "Starz Encore", HBO: "HBO", CINEMAX: "Cinemax", MOREMAX: "Cinemax", OUTERMAX: "Cinemax", MOVIEMAX: "Cinemax",
    THRILLERMAX: "Cinemax", "ACTION MAX": "Cinemax", "5 STARMAX": "Cinemax", SHOWTIME: "Showtime", STARZ: "Starz", EPIX: "MGM+", MGM: "MGM+", SCREENPIX: "ScreenPix",
    MOVIEPLEX: "MoviePlex", INDIEPLEX: "MoviePlex", RETROPLEX: "MoviePlex" };
  // Channel lineups of one brand: a folder each.
  const BRAND = /^(MUSIC CHOICE|DAZN)(?: |$)/;
  const BRAND_KIND = { "MUSIC CHOICE": "music", DAZN: "sports" }, BRAND_LABEL = { "MUSIC CHOICE": "Music Choice", DAZN: "DAZN" };
  // Stations of a network named by their number ("TELEMUNDO 51 (WSCV) MIAMI", "UNIVISION23 (WLTV)", "MY 9 WWOR NEW YORK").
  const STATION_NET = { TELEMUNDO: "telemundo", UNIVISION: "univision", MY: "mynet", MYTV: "mynet" };
  // Other local stations and local news: a call sign ("(WHDH)", "WXYZ-TV"), a known station name ("KIRO 7", "WGN9"), a station number
  // with "PLUS" ("FOX 5 PLUS"), or a city news name ("NBC BOSTON NEWS").
  const STATION = /\([KW][A-Z]{2,3}(?:-[A-Z]{1,2}\d?)?\)|\b[KW][A-Z]{2,3}-(?:TV|DT|CD|LD)\d?\b|^(?:NEWS 12|NEW JERSEY 12|SPECTRUM (?:BAY )?NEWS|BOSTON 25|7NEWS|KTLA|KUHT|KIRO|WGN ?\d|CBSN [A-Z]|DISTRICT (?:KNOWLEDGE|OF COLUMBIA))|^(?:ABC|CBS|NBC|FOX) (?:\d{1,2} PLUS|[A-Z ]+ NEWS)(?: |$)/;
  const US_TAG = /^\s*[|[(]?\s*(?:US|USA)\s*[|:\])]\s*/i;
  // Feed marks: "(2)", "(E)", "(West)", "#2", and the one or two letter feed tags some providers add ("(A)", "(PC)", "(SP)").
  const FEED_MARKS = /[([]\s*(?:\d{1,2}|[A-Z]{1,2}|EAST|WEST|PACIFIC)\s*[)\]]|#\d{1,2}\b/gi;
  const QUALITY = /(^|[^\p{L}\p{N}])(?:RAW|\d{2,3}\s?FPS|FHD|UHD|HD|SD|HQ|4K|8K|3840P|2160P|1080P|1080I|720P|480P|HEVC|H\.?26[45]|HDR10\+?|HDR|BACKUP|VIP|LOW|MULTI-?AUDIO)(?![\p{L}\p{N}])/giu;
  // "CENTRAL" is not a feed word: it ends real names ("Comedy Central", "Game Show Central").
  const FEED_WORDS = new Set(["EAST", "WEST", "PACIFIC", "MOUNTAIN", "ALT", "ALTERNATE", "FEED", "BACKUP", "OPT", "OPTION"]);
  const SUFFIX = new Set(["NETWORK", "CHANNEL", "TV"]);
  const words = (s) => String(s || "").toUpperCase().split(/[^\p{L}\p{N}&+!]+/u).filter(Boolean);

  /** Network key of a clean name: "AMC West", "AMC (2)", "AMC Channel", "AMC +1" -> "AMC"; "FX" and "FXX" stay apart. */
  function netKey(clean) {
    let t = String(clean || "");
    for (let i = 0; i < 2; i++) t = t.replace(SUFFIX_TAG, "");
    t = t.replace(FEED_MARKS, " ").replace(QUALITY, "$1 ");
    const w = words(t);
    if (w.length > 1 && /^\+\d$/.test(w[w.length - 1])) w.pop();
    if (w.length && w[w.length - 1].length > 2 && /\+\d$/.test(w[w.length - 1])) w[w.length - 1] = w[w.length - 1].slice(0, -2);
    for (let i = w.length - 1; i >= 0; i--) if (FEED_WORDS.has(w[i])) w.splice(i, 1);
    if (w.length > 1 && (w[w.length - 1] === "E" || w[w.length - 1] === "W")) w.pop();
    while (w.length > 1 && SUFFIX.has(w[w.length - 1])) w.pop();
    return w.join(" ") || String(clean || "").toUpperCase().trim();
  }

  /** Feed quality from its own name (the TV's LiveOrganizer.feedScore). */
  function feedScore(raw, group, us) {
    const t = raw + " " + group;
    let s = /(?<![\p{L}\p{N}])(?:4K|UHD|2160P?)(?![\p{L}\p{N}])/iu.test(t) ? 40 : /(?<![\p{L}\p{N}])(?:FHD|1080[PI]?)(?![\p{L}\p{N}])/iu.test(t) ? 30
      : /(?<![\p{L}\p{N}])(?:HD|720P?)(?![\p{L}\p{N}])/iu.test(t) ? 20 : /(?<![\p{L}\p{N}])(?:SD|480P?|360P?|LOW)(?![\p{L}\p{N}])/iu.test(t) ? -10 : 0;
    if (/(?:50|60)\s?FPS/i.test(t)) s += 6;
    if (/(?<![\p{L}\p{N}])RAW(?![\p{L}\p{N}])/iu.test(t)) s += 4;
    if (/(?<![\p{L}\p{N}])(?:BACKUP|ALT|ALTERNATE|OPT|OPTION|COPY)(?![\p{L}\p{N}])|[([]\s*\d{1,2}\s*[)\]]/iu.test(raw)) s -= 30;
    if (/(?<![\p{L}\p{N}])(?:WEST|PACIFIC|MOUNTAIN)(?![\p{L}\p{N}])|[([]\s*W\s*[)\]]|\sW$/iu.test(raw)) s -= 8;
    if (/\+\s?\d(?!\p{N})/u.test(raw)) s -= 15;
    if (us) s += 10;
    return s;
  }

  /**
   * Who a channel is. { key, label, kind, net (catalog entry or null), region ("home", "philly", "national", ""),
   * family (true for a folder of separate channels: event channels, a free service, a country) }.
   * [section] is the old organizer's section for this channel, the fallback kind.
   */
  function identify(raw, group, country, section) {
    const us = country === "US" || country === "" || country === "Other";
    if (!us) return { key: "intl:" + country, label: country + " channels", kind: "intl", net: null, region: "", family: true };
    // A second country tag after "US:" ("US: IT| PIRATI DEI CARAIBI CHANNEL") is the channel's real country.
    const inner = String(raw).replace(US_TAG, "");
    if (inner !== String(raw)) { const c2 = LO.country("", inner); if (c2 && c2 !== "US") return { key: "intl:" + c2, label: c2 + " channels", kind: "intl", net: null, region: "", family: true }; }
    let clean = LO.cleanName(raw).replace(RAISED, " ").replace(/\s{2,}/g, " ").trim();
    for (let i = 0; i < 2; i++) clean = clean.replace(NAME_TAG, "");
    const ev = EVENT_RE.exec(clean) || EVENT_RE.exec(inner);
    if (ev) { const p = ev[1].toUpperCase(); return { key: "ev:" + p, label: p.replace("PPV", "PPV") + " event channels", kind: "events", net: null, region: "", family: true }; }
    if (/^\s*PPV\s*[:|]/i.test(inner)) return { key: "ev:PPV", label: "PPV event channels", kind: "events", net: null, region: "", family: true };
    if (/(?:^|[^\d])24\s*[/x×-]?\s*7(?!\d)|(?:^|[^\d])24\s?H(?:RS?)?(?![\p{L}\p{N}])/iu.test(raw + " " + group)) return { key: "f:247", label: "24/7 channels", kind: "247", net: null, region: "", family: true };
    // A free-service channel named by its service ("Pluto TV: Big Brother") stays with that service, even when a network shares the name.
    const fastName = FAST_RE.exec(raw);
    if (fastName) return fastOf(fastName);
    const k = netKey(clean);
    const hit = BY_KEY.get(k);
    if (hit) return { key: hit.id, label: hit.label, kind: hit.kind, net: hit, region: "national", family: false };
    // Local stations: "FOX 54 WZDX Huntsville", "6ABC WPVI Philadelphia", "CBS 2 New York" belong to their network.
    const w = words(clean);
    for (const x of w) {
      const sign = x.replace(/(?:TV|DT|CD|LD)?\d*$/, "");
      if (HOME[sign]) return affiliate(HOME[sign], "home");
      if (PHILLY[sign]) return affiliate(PHILLY[sign], "philly");
    }
    const kk = w.join(" ");
    const b = BROADCAST.exec(kk) || /^\d{1,2}(ABC|CBS|NBC|FOX)$/.exec(w[0] || "");
    if (b && !NOT_AFFILIATE.test(kk)) return affiliate(b[1].toLowerCase(), /\bPHILADELPHIA\b/.test(kk) ? "philly" : w.length > 1 ? "market" : "national");
    const sn = (w[0] || "").replace(/\d+$/, "");
    if (STATION_NET[sn] && (sn === "TELEMUNDO" || sn === "UNIVISION" || /\d$/.test(w[0]) || /^\d+$/.test(w[1] || ""))) return affiliate(STATION_NET[sn], w.length > 1 ? "market" : "national");
    if (RSN.test(kk)) return { key: "f:rsn", label: "Regional sports networks", kind: "sports", net: null, region: "", family: true };
    const pm = PREMIUM.exec(k);
    if (pm) { const l = PREMIUM_LABEL[pm[1]]; return { key: "pm:" + l, label: l + " channels", kind: "movies", net: null, region: "", family: true }; }
    const br = BRAND.exec(k);
    if (br) return { key: "br:" + br[1], label: BRAND_LABEL[br[1]] + " channels", kind: BRAND_KIND[br[1]], net: null, region: "", family: true };
    if (STATION.test(clean.toUpperCase())) return { key: "f:stations", label: "Local stations", kind: "local", net: null, region: "", family: true };
    const fast = FAST_RE.exec(raw) || FAST_RE.exec(group.replace(/^\s*US\s*[|:]\s*/i, "") + ":");
    if (fast) return fastOf(fast);
    const kind = { Sports: "sports", News: "news", Entertainment: "ent", Movies: "movies", Kids: "kids", Local: "local", Music: "music", "24/7": "247", "Events & PPV": "events" }[section] || "other";
    const pg = plainGroup(group);
    if (EVENT_GROUP.test(pg)) {
      const p = pg.replace(/(?:^| )(?:PPV|EVENTS?|VIP|ON AIR)(?= |$)/g, " ").replace(/\s{2,}/g, " ").trim() || "PPV";
      const ppv = /(?:^| )(?:PPV|EVENTS?)(?: |$)/.test(pg) && !/(?:^| )(?:TEAM|BALLY SPORTS)$/.test(p);
      return { key: "ev:" + p, label: p + (ppv ? " event channels" : " channels"), kind: "events", net: null, region: "", family: true };
    }
    // The group names a folder for channels with no network of their own ([groups] folds a name in only when every feed
    // of it has one, so "AT&T: Crime + Investigation" stays with the other Crime + Investigation feeds).
    const svc = SERVICE_GROUP.exec(pg);
    const fold = svc ? { key: "svc:" + SERVICE_LABEL[svc[1]], label: SERVICE_LABEL[svc[1]] + " channels", kind }
      : /(?:^| )TV SHOWS(?: |$)/.test(pg) ? { key: "f:247", label: "24/7 channels", kind: "247" }
      : /(?:^| )RELAX(?: |$)/.test(pg) ? { key: "f:relax", label: "Relax channels", kind: "music" }
      : /(?:^| )HORSE RACING(?: |$)/.test(pg) ? { key: "f:racing", label: "Horse racing channels", kind: "sports" }
      // A provider's 4K showcase group ("4K| ³⁸⁴⁰ᴾ"): channels from many countries.
      : !pg && /^\s*[|[(]?\s*4K\s*[|:\])]/i.test(group) ? { key: "f:4k", label: "4K channels", kind } : null;
    return { key: k, label: "", kind, net: null, region: "", family: false, fold };
  }
  /** A to Z with numbers in number order ("NFL 2" before "NFL 10"); the same on the TV, so both list alike. */
  function cmpLabel(a, b) {
    const x = String(a).toLowerCase().match(/\d+|\D+/g) || [], y = String(b).toLowerCase().match(/\d+|\D+/g) || [];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] === y[i]) continue;
      const dx = /^\d/.test(x[i]), dy = /^\d/.test(y[i]);
      if (dx && dy) { const d = +x[i] - +y[i]; if (d) return d < 0 ? -1 : 1; return x[i].length - y[i].length; }
      return x[i] < y[i] ? -1 : 1;
    }
    return x.length - y.length;
  }
  function fastOf(m) { const p = m[1].toUpperCase().replace(/^PLUTO$/, "PLUTO TV"); return { key: "fast:" + p, label: title(p) + " (free channels)", kind: "free", net: null, region: "", family: true }; }
  function affiliate(id, region) { const n = NET.get(id); return { key: id, label: n.label, kind: n.kind, net: n, region, family: false }; }
  const title = (s) => s.split(" ").map((x) => (x.length > 3 ? x[0] + x.slice(1).toLowerCase() : x)).join(" ");
  const REGION_RANK = { home: 0, national: 1, philly: 2, market: 3, "": 1 };

  /**
   * Groups a playlist by network: [{ id, label, kind, net, feeds: [channel index, best first], family }].
   * Every channel is in exactly one group. [chs]: [{ name (raw), group, url }]; [country] and [section] per channel.
   */
  function groups(chs, countryOf, sectionOf) {
    const by = new Map(), info = new Array(chs.length);
    chs.forEach((c, i) => {
      const country = countryOf(i);
      const id = identify(c.name, c.group, country, sectionOf(i));
      info[i] = { id, us: country === "US", score: 0 };
      let g = by.get(id.key);
      if (!g) by.set(id.key, (g = { id: id.key, label: id.label, kind: id.kind, net: id.net, family: id.family, feeds: [] }));
      g.feeds.push(i);
    });
    // Names with no network whose every feed sits in a folder group ("US| AT&T", "HR| HORSE RACING"): into that folder.
    for (const g of [...by.values()]) {
      if (g.family || g.net || !g.feeds.every((i) => info[i].id.fold)) continue;
      const f = info[g.feeds[0]].id.fold;
      let t = by.get(f.key);
      if (!t) by.set(f.key, (t = { id: f.key, label: f.label, kind: f.kind, net: null, family: true, feeds: [] }));
      t.feeds.push(...g.feeds);
      by.delete(g.id);
    }
    // Numbered series of one name ("Music Choice 01" to "60"): one folder.
    const series = new Map();
    for (const g of by.values()) { if (g.family || g.net) continue; const m = /^(.*\D) ?\d{1,3}$/.exec(g.id); if (m && m[1].trim().length > 1) { const p = m[1].trim(); (series.get(p) || series.set(p, []).get(p)).push(g); } }
    for (const [p, gs] of series) {
      if (gs.length < 4) continue;
      const f = { id: "num:" + p, label: "", kind: gs[0].kind, net: null, family: true, feeds: gs.flatMap((g) => g.feeds) };
      for (const g of gs) by.delete(g.id);
      by.set(f.id, f);
    }
    const out = [...by.values()];
    for (const g of out) {
      for (const i of g.feeds) info[i].score = feedScore(chs[i].name, chs[i].group, info[i].us);
      if (g.family) g.feeds.sort((a, b) => cmpLabel(LO.cleanName(chs[a].name), LO.cleanName(chs[b].name)) || a - b);
      else g.feeds.sort((a, b) => (REGION_RANK[info[a].id.region] ?? 1) - (REGION_RANK[info[b].id.region] ?? 1) || info[b].score - info[a].score || a - b);
      if (!g.label) g.label = g.id.startsWith("num:") ? title(g.id.slice(4)) + " channels" : LO.cleanName(chs[g.feeds[0]].name).replace(SUFFIX_TAG, "").trim();
    }
    out.sort((a, b) => cmpLabel(a.label, b.label) || cmpLabel(a.id, b.id));
    return { list: out, info };
  }

  // ---------------------------------------------------------------- what a programme is
  const LEAGUE_TITLE = [
    ["NFL", /^(?:NFL(?: Football)?|(?:Sunday|Monday|Thursday) Night Football)\b/i],
    ["NCAAF", /^(?:College Football|NCAA Football|NCAAF|CFB)\b/i],
    ["MLB", /^(?:MLB(?: Baseball)?|World Series|ALCS|NLCS|ALDS|NLDS|MLB Postseason|MLB Wild Card)\b/i],
    ["NHL", /^(?:NHL(?: Hockey)?|Stanley Cup)\b/i],
    ["NBA", /^(?:NBA(?: Basketball)?|NBA Finals|NBA Playoffs|NBA Cup)\b/i],
  ];
  const NOT_GAME = /\b(?:replay|re-?air|encore|rebroadcast|classic|classics|highlights|condensed|in 60|pre-?game|post-?game|preview|recap|countdown|kickoff show|tonight|live from|draft|combine|press conference)\b/i;
  const MATCHUP = /^(.+?)\s+(?:at|vs\.?|v\.?|versus|@)\s+(.+?)$/i;
  /** A live-game listing in one of J's five leagues: { league, away, home } or null. WNBA, MLS and soccer never pass. */
  function gameOf(p, leagueHint) {
    if (!p || !p.title) return null;
    const t = String(p.title).trim();
    if (/\b(?:WNBA|MLS|soccer|premier league|futbol|f[uú]tbol|liga|serie a|bundesliga|uefa|champions league|nwsl|women'?s)\b/i.test(t + " " + (p.cats || []).join(" "))) return null;
    if (p.rerun || NOT_GAME.test(t) || NOT_GAME.test(String(p.sub || "")) || /\b(?:replay|re-?air|rebroadcast|encore presentation)\b/i.test(String(p.desc || ""))) return null;
    let league = "";
    for (const [id, re] of LEAGUE_TITLE) if (re.test(t)) { league = id; break; }
    const cats = (p.cats || []).join(" ").toLowerCase();
    if (!league && leagueHint) league = leagueHint;
    if (!league && /\bnfl\b/.test(cats)) league = "NFL";
    if (!league && /college football/.test(cats)) league = "NCAAF";
    if (!league) return null;
    const rest = t.replace(/^[^:]*:\s*/, "");
    const m = MATCHUP.exec(rest === t && !/:/.test(t) ? t : rest) || MATCHUP.exec(String(p.sub || ""));
    // "MLB Baseball: World Series Game 3": a game with no teams named, when the guide marks it live or a sports event.
    if (!m) return rest !== t && (p.live || /sports event/i.test(cats)) && /\p{L}{3}/u.test(rest) ? { league, away: rest, home: "" } : null;
    const away = m[1].replace(/^\(\d+\)\s*|\s*\(\d+\)$/g, "").trim(), home = m[2].replace(/\s*\(.*\)\s*$/, "").replace(/^\(\d+\)\s*/, "").trim();
    if (!/\p{L}{3}/u.test(away) || !/\p{L}{3}/u.test(home)) return null;
    return { league, away, home };
  }
  const nick = (team, league) => { const w = String(team || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/); return league === "NCAAF" ? w.join(" ") : w[w.length - 1] || ""; };
  const gameKey = (league, a, b) => league + ":" + (b ? [nick(a, league), nick(b, league)].sort().join("|") : String(a).toLowerCase());

  const MIL_EXCL = /\b(?:star wars|storage wars|cyber ?wars?|bidding wars?|shark wars|console wars|cupcake wars|bridal|food wars|wedding wars|wars of the roses|war of the worlds|warriors? (?:of|basketball)|golden state)\b/i;
  const MILITARY = /\b(?:military|army|navy|naval|air force|usaf|marines?|marine corps|coast guard|pentagon|special forces|navy seals?|green berets|combat|battle(?:s|field|ship)?|warship|warplanes?|submarines?|aircraft carrier|bomber|fighter (?:jet|pilot)s?|dogfights?|top guns?|weapons school|d-day|normandy|wwii|ww2|world war|civil war|vietnam war|korean war|gulf war|veterans?|medal of honor|tanks?|artillery|infantry|airborne|paratroopers?|warfare|invasion|blitz|luftwaffe|pearl harbor|iwo jima|midway|hitler|nazi|wars?)\b/i;
  const AIR_FORCE = /\b(?:air force|usaf|airmen|fighter (?:jet|pilot)s?|top guns?|weapons school|f-1[56]|f-22|f-35|f-117|b-52|b-17|b-2|b-29|a-10|strike eagle|warthog|thunderbirds|stealth|dogfights?|air war|aviation|aerial combat|air warriors|sabres?)\b/i;
  const HISTORY = /\b(?:history|historic(?:al)?|documentary|ancient|archaeolog\w*|civil war|wwii|ww2|world war|revolution(?:ary)?|founding fathers|presidents?|empire|medieval|pharaohs?|ken burns|american experience|nova|frontline|smithsonian|biography|d-day|declassified|lost (?:city|tombs?)|egypt|romans?|vikings?)\b/i;
  const TECH = /\b(?:ai|a\.i\.|artificial intelligence|machine learning|cyber\w*|hack(?:er|ers|ing|ed)?|robot\w*|computers?|computing|silicon valley|tech|technology|internet|software|chips?|semiconductors?|quantum|algorithms?|data breach|ransomware|encryption|digital|gadgets?|innovation|space ?x|rockets?)\b/i;
  const DOC_CATS = /\b(?:documentary|history|historical|biography|docuseries|science|nature|military|war)\b/i;
  const NOT_DOC_CATS = /\b(?:reality|sitcom|comedy|game show|talk|news|cooking|home improvement|sports|soap|animation|movie)\b/i;
  /** Topics of a programme: { docs, military, airforce, tech } from its categories, title and description. */
  function topics(p) {
    if (!p) return {};
    const cats = (p.cats || []).join(" ").replace(/science[ -]fiction|sci-?fi/gi, "scifi");
    const text = (p.title || "") + " " + (p.sub || "") + " " + (p.desc || "");
    const all = text + " " + cats;
    const docCat = DOC_CATS.test(cats), notDoc = NOT_DOC_CATS.test(cats) && !docCat;
    const mil = !notDoc && (/\b(?:military|war)\b/i.test(cats) || (MILITARY.test(all) && !MIL_EXCL.test(all) && (docCat || !cats || MILITARY.test(p.title || ""))));
    const tech = !/\b(?:sitcom|reality|game show|cooking)\b/i.test(cats) && (/\b(?:technology|tech)\b/i.test(cats) || (TECH.test(text.replace(/\bAI\b/g, " ai ")) && (/\b(?:AI|A\.I\.)\b/.test(text) || TECH.test(p.title || "") || /\b(?:science|documentary|business)\b/i.test(cats))));
    const docs = !notDoc && (docCat || (!cats && HISTORY.test(text)) || (HISTORY.test(p.title || "") && !/\breality\b/i.test(cats)));
    const comedy = /\b(?:comedy|sitcoms?|stand-?up)\b/i.test(cats) || (!cats && /\b(?:stand-?up|comedy|comedians?|roast of)\b/i.test(p.title || ""));
    return { docs, military: mil, airforce: mil && AIR_FORCE.test(all), tech, comedy };
  }

  // ---------------------------------------------------------------- rows
  const ZONE = "America/Chicago";
  // Newer browsers put a narrow no-break space before AM / PM: plain spaces, the same text as the TV.
  const fmt = (ms, o) => new Intl.DateTimeFormat("en-US", { timeZone: ZONE, ...o }).format(new Date(ms)).replace(/[\u202f\u00a0]/g, " ");
  const timeCT = (ms) => fmt(ms, { hour: "numeric", minute: "2-digit" }) + " CT";
  const dayKey = (ms) => fmt(ms, { year: "numeric", month: "2-digit", day: "2-digit" });
  /** "Today 6:00 PM CT", "Tomorrow 1:00 PM CT", "Sun 12:00 PM CT". */
  function whenCT(ms, now) {
    const d = dayKey(ms);
    const label = d === dayKey(now) ? "Today" : d === dayKey(now + 864e5) ? "Tomorrow" : fmt(ms, { weekday: "short" });
    return label + " " + timeCT(ms);
  }
  const LEAGUE_ORDER = { NFL: 0, NCAAF: 1, NBA: 2, MLB: 3, NHL: 4 };
  const LEAGUE_LABEL = { NFL: "NFL", NCAAF: "College Football", NBA: "NBA", MLB: "MLB", NHL: "NHL" };
  const TEAM_ALIAS = { "76ERS": ["SIXERS"] };
  // College names nest: "Alabama" is not "Alabama St", "South Alabama" or "Texas A&M" (same lists as LiveHome.kt).
  const OTHER_SCHOOL_AFTER = new Set(["ST", "STATE", "TECH", "A&M", "SOUTHERN", "OH", "OHIO", "MONROE", "MARTIN"]);
  const OTHER_SCHOOL_BEFORE = new Set(["SOUTH", "NORTH", "EAST", "WEST", "EASTERN", "WESTERN", "NORTHERN", "SOUTHERN", "CENTRAL", "MIDDLE", "COASTAL"]);
  function mentionsTeam(w, name, college) {
    if (!name.length) return false;
    for (let i = 0; i + name.length <= w.length; i++) {
      if (name.some((x, k) => w[i + k] !== x)) continue;
      if (!(college && (OTHER_SCHOOL_AFTER.has(w[i + name.length]) || OTHER_SCHOOL_BEFORE.has(w[i - 1])))) return true;
    }
    return false;
  }
  /** A favorite team ({ league, name }) plays in this game. */
  function isMine(team, league, a, b) {
    if (team.league !== league) return false;
    const n = String(team.name || "").toUpperCase();
    const names = [n, ...(TEAM_ALIAS[n] || [])];
    const college = league === "NCAAF";
    return [a, b].some((t) => { const w = words(t); return names.some((x) => mentionsTeam(w, words(x), college)); });
  }

  /**
   * The default view. [idx] from groups(); [chs] channels; [progs](i) a channel's programmes (sorted, may be []);
   * [games] ESPN games ({ league, id, state, start, detail, away, home, casts }); [teams] favorite teams;
   * [eventOf](i) an event channel's own listing ({ title, start, end, untimed }) or null.
   * Returns { rows: [{ id, title, tiles }], groups: idx.list }. A tile: { type: "game"|"team"|"net", group, title,
   * sub, badge, live, mine, start, feeds }.
   */
  function home({ idx, chs, progs, games = [], teams = [], now, eventOf }) {
    const G = idx.list, info = idx.info;
    const groupOfCh = new Int32Array(chs.length);
    G.forEach((g, gi) => { for (const i of g.feeds) groupOfCh[i] = gi; });
    const onAt = (list, t) => (list || []).find((p) => p.start <= t && p.end > t) || null;
    // ---- games: from the guide, event channels and ESPN, merged by teams
    const byKey = new Map();
    const want = (league, a, b) => {
      const k = gameKey(league, a, b);
      let x = byKey.get(k);
      if (!x) byKey.set(k, (x = { key: k, league, away: a, home: b, start: 0, end: 0, live: false, detail: "", feeds: [], epg: [], casts: [], espn: null }));
      return x;
    };
    const domestic = (g) => !g.id.startsWith("intl:") && !g.id.startsWith("fast:") && g.id !== "f:247";
    G.forEach((g) => {
      if (!domestic(g)) return;
      const hint = g.net ? { nfln: "NFL", redzone: "NFL", mlbn: "MLB", nhln: "NHL", nbatv: "NBA" }[g.net.id] : "";
      for (const i of g.feeds) {
        const list = progs(i);
        if (list && list.length) {
          for (const p of list) {
            if (p.end <= now || p.start > now + 8 * 3600e3) continue;
            const gm = gameOf(p, hint); if (!gm) continue;
            const x = want(gm.league, gm.away, gm.home);
            const live = p.start <= now && p.end > now;
            if (live) { x.live = true; x.epg.push(i); }
            if (!x.start || p.start < x.start) { x.start = p.start; x.end = p.end; }
            if (!x.title) x.title = gm.home ? gm.away + " at " + gm.home : gm.away;
            x.feeds.push({ i, live, net: g });
          }
        } else if (g.id.startsWith("ev:") && eventOf) {
          const ep = eventOf(i); if (!ep) continue;
          const lg = { "EV:NFL": "NFL", "EV:NFL SUNDAY TICKET": "NFL", "EV:NCAAF": "NCAAF", "EV:NBA": "NBA", "EV:NBA LEAGUE PASS": "NBA", "EV:NHL": "NHL", "EV:NHL CENTER ICE": "NHL", "EV:MLB": "MLB", "EV:MLB EXTRA INNINGS": "MLB" }[g.id.toUpperCase()];
          if (!lg) continue;
          const m = MATCHUP.exec(ep.title); if (!m) continue;
          const x = want(lg, m[1], m[2]);
          const live = ep.untimed || (ep.start <= now && ep.end > now);
          if (!x.start || ep.start < x.start) { x.start = ep.start; x.end = ep.end; }
          if (live) x.live = true;
          if (!x.title) x.title = m[1] + " at " + m[2];
          x.feeds.push({ i, live, net: g, event: true });
        }
      }
    });
    for (const e of games) {
      if (!(e.league in LEAGUE_ORDER) || e.state === "post") continue;
      const a = e.league === "NCAAF" ? e.away.short || e.away.name : e.away.name || e.away.nick, b = e.league === "NCAAF" ? e.home.short || e.home.name : e.home.name || e.home.nick;
      const x = want(e.league, a, b);
      x.espn = e; x.detail = e.detail || ""; x.casts = e.casts || [];
      if (e.state === "in") x.live = true;
      x.start = e.start || x.start;
      if (!x.end) x.end = e.start + ({ NFL: 210, NCAAF: 210, MLB: 180, NBA: 150, NHL: 150 }[e.league] || 180) * 60000;
      x.title = (e.away.short || e.away.nick || a) + " at " + (e.home.short || e.home.nick || b);
      // Networks ESPN names: their feeds, the ones whose guide shows this game first.
      for (const c of x.casts) {
        const net = BY_KEY.get(netKey(c)) || NET.get(String(c).toLowerCase());
        const gi = net ? G.findIndex((g) => g.id === net.id) : -1;
        // Other cities' stations are left out: they carry their own market's game.
        if (gi >= 0) for (const i of G[gi].feeds) if (info[i].id.region !== "market") x.feeds.push({ i, live: false, net: G[gi], cast: true });
      }
    }
    const philly = (x) => /philadelphia|eagles|phillies|flyers|76ers|sixers/i.test(x.away + " " + x.home);
    const all = [...byKey.values()].filter((x) => x.feeds.length && (x.live || x.start > now - 30 * 60000));
    for (const x of all) {
      // Feed order: the guide shows it now, then event channels, then the networks ESPN names; Philadelphia's own
      // station first for a Philadelphia team, else Huntsville's.
      const rank = (f) => (f.live && !f.event ? 0 : f.event ? 1 : f.cast ? 2 : 3) * 10 + (philly(x) && info[f.i].id.region === "philly" ? 0 : info[f.i].id.region === "home" ? 1 : 2);
      const seen = new Set();
      x.feedList = x.feeds.slice().sort((a, b) => rank(a) - rank(b) || info[b.i].score - info[a.i].score || a.i - b.i).filter((f) => !seen.has(f.i) && seen.add(f.i));
      const lead = x.feedList[0];
      x.netLabel = lead.event ? LO.cleanName(chs[lead.i].name).replace(/\s*[:|].*$/, "") : lead.net.label;
    }
    const gameTile = (x, mine) => ({
      type: "game", league: x.league, group: x.feedList[0].net.id, title: x.title,
      sub: LEAGUE_LABEL[x.league] + " · " + x.netLabel, badge: x.live ? (mine ? "Live · ★ My team" : "Live") + (x.detail ? " · " + x.detail : "") : whenCT(x.start, now),
      live: x.live, mine, start: x.start, feeds: x.feedList.map((f) => f.i),
    });

    // ---- My Teams: one tile per favorite team, live games pinned first
    const myTiles = [];
    for (const t of teams) {
      const mine = all.filter((x) => isMine(t, x.league, x.away, x.home)).sort((a, b) => (b.live - a.live) || a.start - b.start);
      const x = mine[0];
      if (x) myTiles.push({ ...gameTile(x, true), team: t.name });
      else myTiles.push({ type: "team", league: t.league, group: "", team: t.name, title: t.name, sub: LEAGUE_LABEL[t.league] || t.league, badge: "No game listed", live: false, mine: true, start: Infinity, feeds: [] });
    }
    myTiles.sort((a, b) => (b.live - a.live) || a.start - b.start);
    // ---- Live Games: live now, then starting in the next 3 hours
    const lg = all.filter((x) => x.live || x.start - now <= 3 * 3600e3)
      .map((x) => gameTile(x, teams.some((t) => isMine(t, x.league, x.away, x.home))))
      .sort((a, b) => (b.live - a.live) || (b.mine - a.mine) || (a.live ? LEAGUE_ORDER[a.league] - LEAGUE_ORDER[b.league] : 0) || a.start - b.start).slice(0, 24);

    // ---- "On now" rows: one tile per network, from the feed whose guide has listings
    const netNow = (g) => {
      for (const i of g.feeds) { const list = progs(i); if (list && list.length) return { i, cur: onAt(list, now), list }; }
      return null;
    };
    const topicRow = (want, tag, cap, sortExtra) => {
      const tiles = [];
      G.forEach((g) => {
        if (g.family || !domestic(g) || ["sports", "kids", "events", "music"].includes(g.kind)) return;
        const n = netNow(g);
        const tagged = g.net && g.net.tags.has(tag);
        if (!n) { if (tagged) tiles.push({ type: "net", group: g.id, title: g.label, sub: "No guide for this channel", badge: "", live: false, start: 0, feeds: g.feeds, score: 1, net: g }); return; }
        if (!n.cur) return;
        const tp = topics(n.cur);
        if (!tp[want]) return;
        const score = 10 + (tagged ? 5 : 0) + (sortExtra ? sortExtra(tp) : 0);
        const feeds = [n.i, ...g.feeds.filter((i) => i !== n.i)];
        tiles.push({ type: "net", group: g.id, title: g.label, sub: n.cur.title, badge: "On now · until " + timeCT(n.cur.end), live: true, start: n.cur.start, feeds, score, net: g });
      });
      return tiles.sort((a, b) => b.score - a.score || (a.net.net ? a.net.net.rank : 999) - (b.net.net ? b.net.net.rank : 999) || cmpLabel(a.title, b.title)).slice(0, cap).map(({ score, net, ...t }) => t);
    };
    const docs = topicRow("docs", "docs", 15);
    const mil = topicRow("military", "military", 15, (tp) => (tp.airforce ? 20 : 0));
    const tech = topicRow("tech", "tech", 15);
    const comedy = topicRow("comedy", "comedy", 15);

    // ---- Primetime Entertainment: curated networks in catalog order; before 7 PM, tonight's 7 PM show
    const hourCT = +fmt(now, { hour: "numeric", hourCycle: "h23" });
    const prime = [];
    for (const n of ORDER) {
      if (!n.tags.has("prime")) continue;
      const g = G.find((x) => x.id === n.id); if (!g) continue;
      const nn = netNow(g);
      let sub = "", badge = "", live = false, feeds = g.feeds;
      if (nn) {
        feeds = [nn.i, ...g.feeds.filter((i) => i !== nn.i)];
        const tonight = hourCT < 19 ? nn.list.find((p) => p.start >= now && +fmt(p.start, { hour: "numeric", hourCycle: "h23" }) >= 19 && dayKey(p.start) === dayKey(now)) : null;
        if (tonight) { sub = tonight.title; badge = "Tonight " + timeCT(tonight.start); }
        else if (nn.cur) { sub = nn.cur.title; badge = "On now · until " + timeCT(nn.cur.end); live = true; }
      }
      prime.push({ type: "net", group: g.id, title: n.label, sub: sub || "No guide for this channel", badge, live, start: 0, feeds });
    }
    const rows = [
      { id: "myteams", title: "My Teams", tiles: myTiles },
      { id: "games", title: "Live Games", tiles: lg },
      { id: "docs", title: "History & Docs On Now", tiles: docs },
      { id: "military", title: "Military On Now", tiles: mil },
      { id: "tech", title: "Cyber, AI & Tech On Now", tiles: tech },
      { id: "comedy", title: "Comedy On Now", tiles: comedy },
      { id: "prime", title: "Primetime Entertainment", tiles: prime },
    ];
    return { rows };
  }
  /** Kinds for the chips in All Channels. */
  const KINDS = [["all", "All"], ["sports", "Sports"], ["news", "News"], ["ent", "Entertainment"], ["docs", "Docs"], ["movies", "Movies"], ["local", "Local"],
    ["kids", "Kids"], ["music", "Music"], ["events", "Events"], ["247", "24/7"], ["free", "Free channels"], ["intl", "International"], ["other", "Other"]];
  return { CATALOG, netKey, identify, groups, gameOf, topics, gameKey, home, isMine, whenCT, timeCT, KINDS, feedScore, cmpLabel };
})();
// <<< LiveHome

const LV = (() => {
  // In memory only (this session): the playlist is not stored on the device.
  let st = { status: "idle", list: null, msg: "", key: "" };
  let view = { sec: "", q: "", shown: 0 };
  // The playlist load in flight: { url, p }. Keyed by link, so a new link never waits on the old link's load
  // (that load's answer is dropped by load()'s key guard, which left the new view on its spinner for good).
  let loading = null;
  const PAGE = 120;

  // ---- pure: guide keys, event titles, networks (no DOM; tools test these; mirrors data/Epg.kt LiveFill) ----
  /** Key a channel borrows a guide by: "US| ESPN 2 FHD" and "ESPN2 (backup)" -> "espn2"; East and plain share, West stays apart. */
  function gkey(n) {
    let t = LO.cleanName(String(n || "").replace(/[([]\s*(?:backup|bk|alt|alternate)\b[^)\]]*[)\]]/gi, " ")).toLowerCase();
    t = t.replace(/&/g, " and ")
      .replace(/[([]\s*w\s*[)\]]/g, " west ").replace(/[([]\s*e\s*[)\]]/g, " ").replace(/\bpacific\b/g, "west");
    t = t.replace(/\b(?:hd|fhd|uhd|sd|4k|east|eastern|feed|backup|hevc|raw|1080p|720p)\b/g, " ");
    t = t.replace(/[^a-z0-9+!]+/g, " ").trim().replace(/ (?:us|usa)$/, "").replace(/\b([a-z]+) (\d{1,2})\b/g, "$1$2");
    return t;
  }
  // Huntsville stations first in Local and in Games (call sign -> network).
  const HOME_LOCALS = [["whnt", "CBS"], ["waay", "ABC"], ["waff", "NBC"], ["wzdx", "FOX"], ["whdf", "CW"]];
  const HOME_RE = /(?:^|[^a-z0-9])(whnt|waay|waff|wzdx|whdf)(?:-?(?:tv|dt|cd|ld)?\d{0,2})?(?![a-z0-9])/;
  /** Position of a Huntsville station in HOME_LOCALS, or -1. */
  function homeRank(name) { const m = HOME_RE.exec(String(name || "").toLowerCase()); return m ? HOME_LOCALS.findIndex(([c]) => c === m[1]) : -1; }
  const NET_EXCL = /\b(?:news|sports?|business|deportes|weather|kids|family|life|soul|movies|classic|plus|now|live|reality|drama|mystery|comedy|soccer|nation|extra|college|latino|ocho|espanol)\b/;
  /** Network of a plain network or affiliate channel ("ESPN", "FOX 54 Huntsville", "SEC Network"), or "". */
  function netOf(name) {
    const h = homeRank(name); if (h >= 0) return HOME_LOCALS[h][1];
    const k = gkey(name);
    if (/^(?:sec network|secn|sec)$/.test(k)) return "SECN";
    if (/^(?:acc network|accn|acc)$/.test(k)) return "ACCN";
    if (/^(?:big ten network|big ten|big10 network|big10|btn)$/.test(k)) return "BTN";
    if (/^(?:espn|espn2|espnu)$/.test(k)) return k.toUpperCase();
    if (NET_EXCL.test(k) || k.includes("+")) return "";
    const m = /(?:^| )(cbs|fox|abc|nbc|cw)\d{0,2}(?= |$)/.exec(k);
    return m ? m[1].toUpperCase() : "";
  }
  /** ESPN broadcast name -> the same codes ("SEC Network" -> "SECN", "The CW" -> "CW"). */
  function castNet(b) {
    const u = String(b || "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    return { SECNETWORK: "SECN", ACCNETWORK: "ACCN", BIGTENNETWORK: "BTN", BIGTEN: "BTN", THECW: "CW" }[u] || u;
  }
  const sportMin = (t) => /\b(?:nfl|ncaaf|cfb|football|redzone|xfl|ufl|cfl)\b/.test(t) ? 210 : /\b(?:ufc|boxing|ppv|mma|pfl|wwe|aew|bellator|golf|pga)\b/.test(t) ? 240
    : /\b(?:mlb|baseball|milb)\b/.test(t) ? 180 : /\b(?:nba|wnba|ncaab|ncaam|basketball|nhl|hockey|ahl)\b/.test(t) ? 150
    : /\b(?:mls|epl|soccer|premier league|la ?liga|serie a|bundesliga|uefa|champions league|futbol|liga mx)\b/.test(t) ? 120 : 180;
  const TZ = { et: "America/New_York", est: "America/New_York", edt: "America/New_York", ct: "America/Chicago", cst: "America/Chicago", cdt: "America/Chicago",
    mt: "America/Denver", mst: "America/Denver", mdt: "America/Denver", pt: "America/Los_Angeles", pst: "America/Los_Angeles", pdt: "America/Los_Angeles",
    uk: "Europe/London", bst: "Europe/London", gmt: "UTC", utc: "UTC" };
  /** Minutes the zone is ahead of UTC at [ms] (device zone when tz is ""). */
  function zoneOff(tz, ms) {
    if (!tz) return -new Date(ms).getTimezoneOffset();
    try {
      const p = {};
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
        .formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
      return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(ms / 60000) * 60000) / 60000);
    } catch { return -new Date(ms).getTimezoneOffset(); }
  }
  const AMPM = /(?:^|[^\d:])(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?\s*m\b\.?\s*(et|est|edt|ct|cst|cdt|mt|mst|mdt|pt|pst|pdt|uk|gmt|bst|utc)?\b/gi;
  const CLK24 = /(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)\s*(et|est|edt|ct|cst|cdt|mt|mst|mdt|pt|pst|pdt|uk|gmt|bst|utc)?\b/gi;
  const DATES = /\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day)?\b\.?,?|\b\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?\b/gi;
  const JUNK = /^[\s|:;,.\-–()[\]@]+|[\s|:;,.\-–()[\]@]+$/g;
  const NO_EVENT = /\b(?:no (?:event|game|stream)s?|off ?air|offline|tba|tbd|coming soon|not started|starts soon)\b/i;
  /**
   * An event channel's own listing: "NCAAF 05: Alabama vs Tennessee 3:30PM ET" -> { title: "Alabama vs Tennessee", start, end }.
   * The start is the nearest day with that time in that zone; finished events give null. No time: untimed (on now).
   */
  function eventProg(name, group, now) {
    let s = LO.cleanName(name).replace(/\s+/g, " ");
    let hh = -1, mm = 0, tz = "", m, last = null;
    AMPM.lastIndex = 0; while ((m = AMPM.exec(s))) last = m;
    if (last) { hh = (+last[1] % 12) + (last[3].toLowerCase() === "p" ? 12 : 0); mm = +(last[2] || 0); tz = TZ[(last[4] || "").toLowerCase()] || ""; }
    else { CLK24.lastIndex = 0; while ((m = CLK24.exec(s))) last = m; if (last) { hh = +last[1]; mm = +last[2]; tz = TZ[(last[3] || "").toLowerCase()] || ""; } }
    if (last) { const lead = /^\d/.test(last[0]) ? 0 : 1; s = s.slice(0, last.index + lead) + " " + s.slice(last.index + last[0].length); }
    // A date in the name ("10/11", "Oct 11") picks the day; otherwise the nearest day with that time.
    let md = null;
    const dm = /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/.exec(s), dn = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(s);
    if (dm && +dm[1] >= 1 && +dm[1] <= 12 && +dm[2] >= 1 && +dm[2] <= 31) md = [+dm[1], +dm[2]];
    else if (dn && +dn[2] >= 1 && +dn[2] <= 31) md = ["janfebmaraprmayjunjulaugsepoctnovdec".indexOf(dn[1].toLowerCase()) / 3 + 1, +dn[2]];
    s = s.replace(DATES, " ").replace(/[([]\s*[)\]]/g, " ").replace(/\s+/g, " ").replace(JUNK, "");
    const SEP = /\s(?:vs\.?|v\.?|versus|at)\s|\s?@\s?/i;
    let prefix = "";
    const p = /^([^:|]{1,30}?)\s*(?:[:|]|\s[-–]\s)\s*(?=\S)/.exec(s);
    if (p && !SEP.test(" " + p[1] + " ")) { prefix = p[1].trim(); s = s.slice(p[0].length); }
    else { const q = /^([A-Za-z+]+(?: [A-Za-z+]+){0,2} ?\d{1,3})\s+(?=\S.*(?:\s(?:vs\.?|v\.?|versus|at)\s|@))/i.exec(s); if (q) { prefix = q[1]; s = s.slice(q[0].length); } }
    s = s.replace(JUNK, "");
    if (!s || NO_EVENT.test(s) || !(prefix || last)) return null;
    let title = "";
    const v = /^(.+?)(?:\s(vs\.?|v\.?|versus|at)\s|\s?(@)\s?)(.+)$/i.exec(s);
    if (v) {
      const a = v[1].replace(JUNK, ""), b = v[4].replace(JUNK, "");
      if (!/[a-z]/i.test(a) || !/[a-z]/i.test(b)) return null;
      title = a + (v[3] || /^at$/i.test(v[2]) ? " at " : " vs ") + b;
    } else {
      if (!prefix || !last || !/[a-z]{2}/i.test(s)) return null;
      title = /^[A-Za-z+ ]+ ?\d{1,2}$/.test(prefix) ? s : prefix + ": " + s;
    }
    const dur = sportMin((name + " " + (group || "")).toLowerCase()) * 60000;
    if (hh < 0) { const st0 = Math.floor(now / 3600000) * 3600000; return { title, start: st0, end: st0 + dur, untimed: true, src: "event" }; }
    let best = null;
    const off = zoneOff(tz, now), wall = new Date(now + off * 60000);
    const days = md ? [-1, 0, 1].map((y) => [wall.getUTCFullYear() + y, md[0] - 1, md[1]]) : [-1, 0, 1].map((d) => [wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + d]);
    for (const [y, mo, d] of days) {
      const guess = Date.UTC(y, mo, d, hh, mm);
      const start = guess - zoneOff(tz, guess - off * 60000) * 60000, end = start + dur;
      const gap = now < start ? start - now : now >= end ? now - end + 1 : 0;
      if (!best || gap < best.gap) best = { start, end, gap };
    }
    if (now >= best.end || best.start - now > 18 * 3600000) return null;
    return { title, start: best.start, end: best.end, src: "event" };
  }
  /** The live or next game on a network from schedules already loaded: { title, start, end, live, detail }. */
  function gameProg(net, games, now) {
    if (!net) return null;
    let live = null, next = null;
    for (const g of games) {
      if (g.state === "post" || !g.casts.some((b) => castNet(b) === net)) continue;
      if (g.state === "in") { if (!live || g.start > live.start) live = g; }
      else if (g.start > now - 30 * 60000 && g.start - now < 12 * 3600000 && (!next || g.start < next.start)) next = g;
    }
    const g = live || next; if (!g) return null;
    const dur = ({ football: 210, baseball: 180, basketball: 150, hockey: 150, soccer: 120 }[g.L && g.L.sport] || 180) * 60000;
    const sep = g.L && g.L.sport === "soccer" ? " vs " : " at ";
    return { title: (g.away.short || g.away.name) + sep + (g.home.short || g.home.name), start: g.start, end: Math.max(g.start + dur, live ? now + 30 * 60000 : 0), live: !!live, detail: g.detail || "", src: "game" };
  }
  // Which guide id a channel reads (mirrors data/Epg.kt GuideMatch; GuideMatchTest and tools/epg/coverage.mjs check both).
  // [chs]: { name, group, id } with id the playlist's guide id ("" for none). Returns arrays by index:
  // idOf (lower-case guide id or ""), how ("own", "name", "lineup", "idstem", "callsign", "network", "west" or ""), shift (ms).
  // Only borrows an id another copy of the same name, id stem or call sign already carries.
  const GM_WEST_MS = 3 * 3600000;
  const GM_LINEUP = /^\s*(?:TV|(?!RK)[A-Z]{2}(?: (?:EN|FR))?)\s*[:|]\s*/; // not RK: Roku's own channels read Roku's guide (GX)
  const GM_FAST = /^\s*(?:PRIME|AMAZON|TUBI|RK|ROKU|PLUTO(?: ?TV)?|PLEX|XUMO|SAMSUNG(?: TV PLUS)?|VIZIO|LG|DISTRO|STIRR|FREEVEE|FAST)\s*[:|]/i;
  const GM_CALL_PAREN = /\(([KW][A-Z]{2,3})(?:-[A-Z]{2})?\)/;
  const GM_CALL_LEAD = /^(?:[A-Z&+]{2,6}\s*[:|]\s*)*([KW][A-Z]{2,3})(?:-?(?:TV|DT|CD|LD))?\b(?=.*\b(?:ABC|CBS|NBC|FOX|CW|PBS|MYTV|TELEMUNDO|UNIVISION|ION)(?![A-Z]))/;
  const GM_SUFFIX = { US: "us", Canada: "ca", UK: "uk" };
  const GM_BROADCAST = new Set(["abc", "cbs", "nbc", "fox", "cw", "telemundo", "univision", "unimas", "mynet", "ion", "pbs"]);
  /** Catalog network of a plain copy ("AT&T: MS NOW" and "US: MSNBC HD" -> "msnbc"), "|w" for West; null for free lineups, alternate feeds, folders, other countries and station networks. */
  // Borrowing by catalog name only inside a pay-TV lineup ("AT&T: E!", "TV: MS NOW"); [lender] copies may be anywhere.
  const GM_PAY = /^\s*(?:AT&T|ATT|TV|DIRECTV|DTV|SLING|SPECTRUM|FUBO(?:TV)?|PHILO|HULU|YOUTUBE TV|YTTV|DISH|XFINITY|FIOS|VERIZON)\s*[:|]/i;
  function gmNetKey(ch, country, key, lender) {
    if (GM_FAST.test(ch.name || "") || /\b(?:alt|alternate)\b/i.test(ch.name || "")) return null;
    if (!lender && (country !== "US" || !GM_PAY.test(ch.name || ""))) return null;
    const r = LH.identify(ch.name || "", ch.group || "", country, "");
    if (!r.net || r.fold || r.kind === "intl" || r.region === "market" || GM_BROADCAST.has(r.key)) return null;
    return r.key + (/\bwest\b/.test(key) ? "|w" : "");
  }
  const gmStem = (id) => { const m = /^(.+)\.([a-z]{2})$/.exec(id); return m ? [m[2], m[1].replace(/[^a-z0-9+!]/g, "")] : null; };
  const gmUsOk = (country, id) => { if (country !== "US") return true; const s = gmStem(id); return !s || s[0] === "us"; };
  function westTwin(key) { const m = /^(.+) west$/.exec(key); return m && !/\b(?:sports?|sportsnet|news|bally|weather|abc|cbs|nbc|fox|cw|pbs)\b/.test(key) ? m[1] : null; }
  function callSign(name) { const u = String(name || "").toUpperCase(); const m = GM_CALL_PAREN.exec(u) || GM_CALL_LEAD.exec(u); return m ? m[1].toLowerCase() : null; }
  function guideMatch(chs) {
    const n = chs.length, gk = chs.map((c) => gkey(c.name)), own = chs.map((c) => String(c.id || "").trim().toLowerCase());
    const donor = new Map(), stems = new Map(), local = new Map(), nets = new Map(), idNets = new Map(), ctry = new Array(n);
    const countryOf = (i) => ctry[i] == null ? (ctry[i] = LO.country(chs[i].group || "", chs[i].name || "")) : ctry[i];
    for (let i = 0; i < n; i++) {
      const id = own[i]; if (!id) continue;
      if (gk[i] && !donor.has(gk[i])) donor.set(gk[i], id);
      const t = String(chs[i].name || "").replace(GM_LINEUP, ""), lk = t !== String(chs[i].name || "") ? gkey(t) : gk[i];
      if (lk && !local.has(countryOf(i) + "|" + lk)) local.set(countryOf(i) + "|" + lk, id);
      const s = gmStem(id); if (s && s[1] && !stems.has(s[0] + "|" + s[1])) stems.set(s[0] + "|" + s[1], id);
      const nk = gmNetKey(chs[i], countryOf(i), lk, true);
      if (nk) { if (!nets.has(nk)) nets.set(nk, id); (idNets.get(id) || idNets.set(id, new Set()).get(id)).add(nk.split("|")[0]); }
    }
    // An id the provider files under two networks ("Hallmark Mystery" filed under hallmark.us) is not lent out.
    for (const [k, v] of [...nets]) if (idNets.get(v).size > 1) nets.delete(k);
    const idOf = new Array(n).fill(""), how = new Array(n).fill(""), shift = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const ch = chs[i];
      let id = own[i] || "", rule = id ? "own" : "";
      if (!id && gk[i] && donor.has(gk[i])) { id = donor.get(gk[i]); rule = "name"; }
      const tagless = String(ch.name || "").replace(GM_LINEUP, "");
      const key = tagless !== String(ch.name || "") ? gkey(tagless) : gk[i];
      if (!id && key) {
        const c = countryOf(i), v = local.get(c + "|" + key) || (key !== gk[i] ? donor.get(key) : "");
        if (v && gmUsOk(c, v)) { id = v; rule = "lineup"; }
        const suf = GM_SUFFIX[c];
        if (!id && suf) { const v = stems.get(suf + "|" + key.replace(/[^a-z0-9+!]/g, "")); if (v) { id = v; rule = "idstem"; } }
        if (!id && suf === "us" && !GM_FAST.test(ch.name || "")) { const cs = callSign(ch.name); const v = cs && stems.get("us|" + cs); if (v) { id = v; rule = "callsign"; } }
        if (!id) { const nk = gmNetKey(ch, c, key, false), v = nk && nets.get(nk); if (v && gmUsOk(c, v)) { id = v; rule = "network"; } }
      }
      const tw = westTwin(key), twinId = tw && donor.get(tw);
      if (twinId && (!id || id === twinId) && gmUsOk(countryOf(i), twinId)) {
        if (!id) rule = "west";
        id = twinId; shift[i] = GM_WEST_MS;
      }
      idOf[i] = id; how[i] = id ? rule : "";
    }
    return { idOf, how, shift };
  }
  // ---- end pure ----

  function xtreamOf(url) {
    try {
      const u = new URL(url.trim());
      if (!u.pathname.endsWith("get.php")) return null;
      const user = u.searchParams.get("username"), pass = u.searchParams.get("password");
      if (!user || !pass) return null;
      return { base: u.origin + u.pathname.replace(/get\.php$/, "").replace(/\/+$/, ""), user, pass };
    } catch { return null; }
  }
  async function getText(url, ms) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms || 45000);
    try {
      const r = await fetch(url, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      if (!r.ok) throw new Error(LIVE_NO);
      return await r.text();
    } catch {
      throw new Error(LIVE_NO); // CORS, blocked or unreachable: the browser can't read this provider
    } finally { clearTimeout(t); }
  }
  // Many providers switch off the playlist download and block browsers, but keep the app API IPTV apps use.
  // The Jarvis relay (cloudflare/relay, /iptv) fetches that channel list; videos still go straight
  // from the provider to the player app.
  async function getViaRelay(url, ms, extra) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms || 60000);
    try {
      const r = await iptvRelayFetch("?u=" + encodeURIComponent(url) + (extra || ""), { signal: ac.signal });
      if (!r.ok) throw new Error(LIVE_NO);
      const ua = r.headers.get("X-Jarvis-UA"); if (ua) st.ua = ua;
      return await r.text();
    } catch { throw new Error(LIVE_NO); } finally { clearTimeout(t); }
  }
  // Why the last signed-in Xtream attempt still produced no channels ("" when it has not run or it worked).
  // load() reads this so an empty answer names its reason instead of one generic line. Never holds the link.
  let xtDiag = "";
  async function loadXtream(x, get = getText) {
    const api = `${x.base}/player_api.php?username=${encodeURIComponent(x.user)}&password=${encodeURIComponent(x.pass)}`;
    let info;
    try { info = JSON.parse(await get(api)).user_info; } catch (e) { return null; } // not an app API: try the M3U download
    if (!info) return null;
    if (+info.auth === 0) throw new Error("The provider rejected the username or password in your playlist link.");
    if (info.status && String(info.status).toLowerCase() !== "active") throw new Error("Your IPTV account is not active. Check with your provider.");
    // Sign-in worked from here on: the account expiry the provider reports rides along with any empty answer.
    const expRaw = info.exp_date == null ? "" : String(info.exp_date).trim();
    const expDate = /^\d+$/.test(expRaw) ? new Date(+expRaw * 1000).toISOString().slice(0, 10) : expRaw;
    const exp = expDate && expDate !== "null" ? ` (account expiry: ${expDate})` : "";
    const formats = Array.isArray(info.allowed_output_formats) ? info.allowed_output_formats.map(String) : [];
    xtTs = !formats.length || formats.includes("ts");
    if (formats.length && !formats.includes("m3u8") && get === getText) throw new Error(LIVE_NO); // .ts only: browsers can't play it
    const cats = {};
    try { (JSON.parse(await get(`${api}&action=get_live_categories`)) || []).forEach((c) => { if (c) cats[String(c.category_id)] = String(c.category_name || ""); }); } catch {}
    let streams;
    try { streams = JSON.parse(await get(`${api}&action=get_live_streams`, 90000)); } catch { xtDiag = `the provider API did not return a channel list${exp}`; return null; }
    if (!Array.isArray(streams)) { xtDiag = `the provider API did not return a channel list${exp}`; return null; }
    if (!streams.length) { xtDiag = `the provider API returned an empty live channel list${exp}`; return null; }
    const out = [];
    for (const o of streams) {
      if (!o || o.stream_id == null || o.stream_id === "") continue;
      const id = String(o.stream_id);
      const icon = typeof o.stream_icon === "string" && /^https?:/i.test(o.stream_icon) ? o.stream_icon : "";
      // epg: the provider has a guide for this copy (often a small share of a big list; see guideMatch below).
      out.push({ sid: id, epg: !!o.epg_channel_id, epgId: String(o.epg_channel_id || ""), name: String(o.name || "").trim() || "Channel " + id, logo: icon, group: cats[String(o.category_id)] || "Other",
        url: `${x.base}/live/${encodeURIComponent(x.user)}/${encodeURIComponent(x.pass)}/${id}.m3u8` });
      if (out.length >= 25000) break;
    }
    if (!out.length) xtDiag = `the provider API returned a channel list with no usable channels${exp}`;
    return out.length ? out : null;
  }
  /** M3u.parseLines: #EXTINF attributes and the URL line after them; /movie/ and /series/ entries are skipped.
   * Returns the channels plus counts of what was seen, so an empty result can say why (empty file, web page,
   * movies only) instead of one generic line. Counts only: never the playlist link or any entry's URL. */
  /** The name starts after the first comma outside quotes ("Eagles at Cowboys, 1:00 PM ET" keeps its comma), as on the TV. */
  function titleComma(line) {
    let quoted = false;
    for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') quoted = !quoted; else if (c === "," && !quoted) return i; }
    return quoted ? line.lastIndexOf(",") : -1;
  }
  function parseM3u(text) {
    const out = [];
    const attr = /([a-zA-Z-]+)="([^"]*)"/g;
    const stats = { entries: 0, vod: 0, extinf: 0, header: false, html: false, size: (text || "").length };
    let pending = null, logo = "", group = "Other", sawContent = false;
    for (const raw of (text || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!sawContent && line) { sawContent = true; if (line.startsWith("<")) stats.html = true; }
      if (/^#EXTM3U/i.test(line)) {
        stats.header = true;
      } else if (/^#EXTINF/i.test(line)) {
        stats.extinf++;
        const a = {}; let m; attr.lastIndex = 0;
        while ((m = attr.exec(line))) a[m[1].toLowerCase()] = m[2];
        logo = (a["tvg-logo"] || "").trim(); group = (a["group-title"] || "").trim() || "Other";
        const i = titleComma(line);
        pending = (i >= 0 ? line.slice(i + 1).trim() : "") || a["tvg-name"] || "Channel";
      } else if (line && !line.startsWith("#") && pending != null) {
        stats.entries++;
        if (!line.includes("/movie/") && !line.includes("/series/")) out.push({ name: pending, logo, group, url: line });
        else stats.vod++;
        pending = null;
        if (out.length >= 25000) break;
      }
    }
    return { list: out, stats };
  }
  /** The channel list as the provider gives it: { raw, viaRelay, xt, parse }. Throws with a reason to show. */
  async function fetchRaw(url) {
    const x = xtreamOf(url);
    let raw = null, viaRelay = false, xt = null, parse = null;
    xtDiag = "";
    if (x && !mixedBlocked(url)) { try { raw = await loadXtream(x); } catch {} if (raw) xt = x; }
    if (!raw && x) { raw = await loadXtream(x, getViaRelay); viaRelay = !!raw; if (raw) xt = x; } // channels open in a player app
    if (!raw) {
      if (mixedBlocked(url)) throw new Error(LIVE_NO); // an http link can't be read from this https page
      let text;
      try { text = await getText(url, 90000); } catch (e) {
        // Sign-in worked but the channel list was empty, and the download failed too: the provider
        // check is the specific fact worth showing, not the generic browser line.
        if (xtDiag) throw new Error(`The playlist loaded but had no live channels in it. Provider check: ${xtDiag}.`);
        throw e;
      }
      const parsed = parseM3u(text);
      raw = parsed.list; parse = parsed.stats;
    }
    return { raw, viaRelay, xt, parse };
  }
  /** Fills st from a fetched or saved list. Throws when no channel in it can be used. */
  function useRaw(url, { raw, viaRelay, xt, parse }, ua) {
    // Guide: a copy with no guide id of its own reads the id another copy of the same network carries (same
    // name, id stem or call sign; West feeds read their East twin 3 hours later). guideMatch mirrors the TV's
    // GuideMatch. The provider's guide table is per stream, so a borrowed id reads through the first copy that owns it.
    const gm = guideMatch(raw.map((ch) => ({ name: ch.name, group: ch.group, id: ch.epg ? ch.epgId : "" })));
    const sidOfId = new Map();
    raw.forEach((ch) => { const e = ch.epg && ch.sid ? String(ch.epgId || "").trim().toLowerCase() : ""; if (e && !sidOfId.has(e)) sidOfId.set(e, ch.sid); });
    // Organize: drop separators and repeated URLs, clean the names, pick a section.
    const seen = new Set(), list = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (LO.isSeparator(ch.name) || seen.has(ch.url)) continue;
      seen.add(ch.url);
      const sec = LO.section(ch.group, ch.name);
      const sid = !gm.idOf[i] ? "" : ch.epg && ch.sid && gm.how[i] !== "west" ? ch.sid : sidOfId.get(gm.idOf[i]) || "";
      list.push({ sid, shift: sid ? gm.shift[i] : 0, name: LO.cleanName(ch.name), raw: ch.name, logo: ch.logo, group: ch.group, url: ch.url, sec });
    }
    if (!list.length) throw new Error("The playlist loaded but had no live channels in it. " + whyEmpty(parse));
    if (isKids()) { // the Kids profile gets the Kids section and nothing else
      const mine = list.filter((c) => c.sec === "Kids"); list.length = 0; list.push(...mine);
      if (!list.length) throw new Error("Your playlist has no kids' channels.");
    }
    if (!viaRelay && list.every((c) => mixedBlocked(c.url))) throw new Error(LIVE_NO);
    st = { status: "ok", list, msg: "", key: url, ext: viaRelay, ua: ua || "", xt, epgGet: viaRelay ? getViaRelay : getText, at: Date.now() };
    // One entry per network (LH): the default view's tiles and All Channels.
    st.chs = list.map((c) => ({ name: c.raw, group: c.group, url: c.url }));
    st.idx = LH.groups(st.chs, (i) => LO.country(list[i].group, list[i].raw), (i) => LO.sectionTV(list[i].group, list[i].raw));
    st.gix = new Map(st.idx.list.map((g) => [g.id, g]));
    epgRestore(url);
    setTimeout(gxLoad, 0); // extra guide for free streaming channels; never holds up the channel list
  }
  /** The exact reason a list had no channels, from the parse counts or the provider API check (never the link itself). */
  function whyEmpty(s) {
    if (s && s.entries > 0 && s.vod === s.entries) return `All ${s.entries} entries in it were movies or series, which Live TV does not show. The link may now point at a video-on-demand playlist instead of the live one.`;
    if (xtDiag) return `Provider check: ${xtDiag}.`;
    if (s && s.html) return "It returned a web page instead of a playlist. The provider may be blocking this app or the link may have changed.";
    if (s && s.size === 0) return "It downloaded an empty file.";
    if (s && !s.header && s.extinf === 0) return `It does not look like a playlist: no playlist header and no channel entries in ${s.size} bytes.`;
    if (s && s.entries > 0) return `None of its ${s.entries} entries could be used as live channels.`;
    return "It contained no channel entries at all.";
  }
  // The last good channel list stays on this device, so Live TV opens at once and still opens when the provider is
  // down. Only lists read through the provider's app API are kept: their stream addresses are rebuilt from the
  // playlist link, so the saved copy holds stream numbers and names, never the login. One list, one playlist link.
  const SAVED = "live_list", REFRESH_MS = 6 * 3600e3;
  async function savedKey(x) { return [...(await sha("live|" + x.base + "|" + x.user + "|" + x.pass))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join(""); }
  const packRaw = (raw) => JSON.stringify(raw.map((c) => [c.sid, c.name, c.group, c.logo, c.epgId]));
  async function saveRaw(x, got, ua) {
    if (!x || !got.xt) return;
    const l = packRaw(got.raw);
    if (l.includes(x.pass) && x.pass.length > 5) return; // a logo address with the login in it
    await IV.kv.put(SAVED, { k: await savedKey(x), l, relay: got.viaRelay, ts: xtTs, ua: ua || "" });
  }
  async function savedRaw(x) {
    if (!x) return null;
    const o = await IV.kv.get(SAVED);
    if (!o || !o.l || o.k !== (await savedKey(x))) return null;
    try {
      const head = `${x.base}/live/${encodeURIComponent(x.user)}/${encodeURIComponent(x.pass)}/`;
      const raw = JSON.parse(o.l).map(([sid, name, group, logo, epgId]) => ({ sid, epg: !!epgId, epgId, name, group, logo, url: head + sid + ".m3u8" }));
      return raw.length ? { raw, viaRelay: !!o.relay, xt: x, parse: null, ts: !!o.ts, ua: o.ua || "", l: o.l } : null;
    } catch { return null; }
  }
  /** One line above the list when the last refresh failed ("" removes it). */
  function note(t) { st.note = t; const n = $("#lvNote"); if (n) { n.textContent = t; n.classList.toggle("hidden", !t); } }
  /** Asks the provider again behind the list on screen. A refused, broken or empty answer changes nothing. */
  let refreshing = null;
  function refresh(url, l) {
    if (refreshing) return refreshing;
    const x = xtreamOf(url);
    refreshing = (async () => {
      const was = xtTs, uaWas = st.ua;
      let got = null, why = "";
      try { got = await fetchRaw(url); } catch (e) { why = (e && e.message) || ""; }
      if (st.key !== url) return;
      // Nothing usable, or only the plain download (no guide) where the app API used to answer: keep what is here.
      if (!got || !got.raw.length || (st.xt && !got.xt)) { xtTs = was; note(/account|password/i.test(why) ? why : "Can't reach your provider right now. These are the channels from last time."); return; }
      note("");
      const ua = st.ua || uaWas;
      st.at = Date.now();
      if (l && got.viaRelay === !!st.ext && packRaw(got.raw) === l) return;
      // Channels are numbered by their place in the list: never swap it under an open player.
      while (document.getElementById("lvPlayer")) { await new Promise((r) => setTimeout(r, 1000)); if (st.key !== url) return; }
      try { useRaw(url, got, ua); } catch { return; }
      saveRaw(x, got, ua).catch(() => {});
      redraw();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  async function load() {
    const url = String((S.init && S.init.m3u_url) || "").trim();
    if (!url) { st = { status: "none", list: null, msg: "", key: "" }; return; }
    if (st.key === url && (st.status === "ok" || st.status === "error")) return;
    st = { status: "loading", list: null, msg: "", key: url };
    const x = xtreamOf(url);
    const old = await savedRaw(x).catch(() => null);
    if (st.key !== url) return;
    if (old) {
      try { useRaw(url, old, old.ua); xtTs = old.ts; refresh(url, old.l); return; } catch { st = { status: "loading", list: null, msg: "", key: url }; }
    }
    try {
      const got = await fetchRaw(url);
      if (st.key !== url) return;
      const ua = st.ua;
      useRaw(url, got, ua);
      saveRaw(x, got, ua).catch(() => {});
    } catch (e) {
      if (st.key === url) st = { status: "error", list: null, msg: navigator.onLine === false ? OFFLINE : (e && e.message) || LIVE_NO, key: url };
    }
  }
  const OFFLINE = "No internet connection. Live TV loads by itself when it is back.";
  const onLive = () => parseRoute().path[0] === "live";
  // The connection came back: load the list that failed. Back in the app after 6 hours: ask for a fresh one.
  window.addEventListener("online", () => { if (st.status === "error") { reset(); if (onLive()) route(); } });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && st.status === "ok" && Date.now() - st.at > REFRESH_MS) refresh(st.key, "");
  });
  // ---------- favorites, recent and sports, like the TV ----------
  // Favorites come from the TV (each profile's own, in the TV's order) and can be changed here: a change goes
  // to the TV too. Channels match by stream number, so the TV's and this app's copies of a link count as one.
  const favKey = (u) => { if (/^#\d+$/.test(String(u))) return String(u); const m = /\/(\d+)(?:\.[A-Za-z0-9]+)?(?:\?.*)?$/.exec(String(u || "")); return m ? "#" + m[1] : String(u || ""); };
  function favs() { return new Set(lists().live.map(favKey)); }
  function keyIdx() {
    if (!st.keyIdx) { st.keyIdx = new Map(); (st.list || []).forEach((c, i) => { const k = favKey(c.url); if (!st.keyIdx.has(k)) st.keyIdx.set(k, i); }); }
    return st.keyIdx;
  }
  const byKeys = (keys) => { const m = keyIdx(), seen = new Set(), out = []; for (const k of keys) { const i = m.get(k); if (i != null && !seen.has(i)) { seen.add(i); out.push(i); } } return out; };
  const RECENT = () => "mcdtv_web_live_recent@" + (S.profile || "p1");
  function recents() { try { const a = JSON.parse(LS.get(RECENT()) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } }
  function noteRecent(ch) { LS.set(RECENT(), JSON.stringify([favKey(ch.url), ...recents().filter((k) => k !== favKey(ch.url))].slice(0, 20))); }
  // Search: every word typed must be in the channel's name, in any order; punctuation and "and" / "&" don't count, and
  // "foxnews" finds FOX NEWS. A name that starts with the search comes first. Then channels showing it right now.
  const plain = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}+]+/gu, " ").trim();
  function search(q) {
    const list = st.list, want = plain(q), ws = want.split(" ").filter(Boolean), tight = want.replace(/ /g, "");
    if (!st.find) st.find = list.map((c) => { const n = plain(c.name), r = plain(c.raw); return { n, all: " " + n + " " + r, tight: (n + "|" + r).replace(/ /g, "") }; });
    if (!tight) return list.map((c, i) => i).filter((i) => list[i].raw.toLowerCase().includes(q)); // only signs, like "|"
    const first = [], rest = [], on = [];
    st.find.forEach((f, i) => {
      if (f.n.startsWith(want)) first.push(i);
      else if (ws.every((w) => f.all.includes(w)) || (tight.length > 2 && f.tight.includes(tight))) rest.push(i);
      else if (tight.length > 2) { const p = nowOn(i); if (p && ws.every((w) => plain(p.title).includes(w))) on.push(i); }
    });
    return first.concat(rest, on);
  }
  /** The show on channel [i] now, from the guide already here (nothing is asked for). */
  function nowOn(i) { const now = Date.now(); return progsOf(i).find((p) => p.start <= now && p.end > now) || null; }
  function filtered() {
    const list = st.list || [];
    const q = view.q.trim().toLowerCase();
    if (q) return search(q);
    if (view.sec === "Favorites") return byKeys(lists().live.map(favKey));
    if (view.sec === "Recent") return byKeys(recents());
    // Sections list channels with a guide first (the real networks), then the rest, each in playlist order.
    const guideFirst = (ix) => ix.filter((i) => list[i].sid).concat(ix.filter((i) => !list[i].sid));
    if (view.sec === "All") return guideFirst(list.map((c, i) => i));
    return [];
  }
  function counts() {
    const c = { Favorites: filteredCount("Favorites"), Recent: filteredCount("Recent"), All: (st.list || []).length };
    return c;
  }
  function filteredCount(sec) { return sec === "Favorites" ? byKeys(lists().live.map(favKey)).length : byKeys(recents()).length; }
  /** Favorites from the cloud when they are newer than this phone's copy (a TV saved them while this app was closed). */
  async function pullFavs() {
    const pid = S.profile || "p1";
    await syncFavs(pid);
    if (Object.keys(favTodo(pid)).length) return; // changes made here have not reached the house yet
    const c = await RC.favGet(pid).catch(() => null); if (!c) return;
    const L = S.plists[pid] || (S.plists[pid] = { watchlist: [], favorites: [], continue: [], ts: 0 });
    if (c.at <= (L.live_fav_at || 0)) return;
    const mine = (L.live_favorites || []).map(favKey).join(","), theirs = c.ids.map((x) => "#" + x).join(",");
    L.live_fav_at = c.at;
    if (mine !== theirs) { L.live_favorites = c.ids.map((x) => "#" + x); savePlists(); redraw(); } else savePlists();
  }
  function redraw() {
    if (st.status !== "ok" || !$("#lvGrid")) return;
    drawGrid(true);
  }
  // Changes to the shared list wait here until the house has them: {stream number: on}, per profile. The shared list
  // is always read first. When it can't be read nothing is written: this phone's copy may be old, and writing it
  // would delete channels other phones and TVs added.
  const FAV_TODO = (pid) => "mcdtv_web_fav_todo@" + pid;
  function favTodo(pid) { try { const o = JSON.parse(LS.get(FAV_TODO(pid)) || "{}"); return o && typeof o === "object" ? o : {}; } catch { return {}; } }
  let favQ = Promise.resolve(); // one at a time, so two quick stars both count
  function syncFavs(pid) { favQ = favQ.then(() => sendFavs(pid)).catch(() => {}); return favQ; }
  async function sendFavs(pid) {
    const todo = favTodo(pid);
    if (!Object.keys(todo).length) return;
    const c = await RC.favGet(pid).catch(() => null);
    if (!c) return; // tried again at the next change and when Live TV opens
    const L = S.plists[pid] || (S.plists[pid] = { watchlist: [], favorites: [], continue: [], ts: 0 });
    // Nobody saved a list yet: start from this phone's.
    const ids = new Set(c.at ? c.ids : (L.live_favorites || []).map(favKey).filter((x) => /^#\d+$/.test(x)).map((x) => x.slice(1)));
    for (const [n, on] of Object.entries(todo)) { if (on) ids.add(n); else ids.delete(n); }
    if (!(await RC.favPut([...ids], pid))) return;
    const now = favTodo(pid);
    for (const [n, on] of Object.entries(todo)) if (now[n] === on) delete now[n];
    LS.set(FAV_TODO(pid), JSON.stringify(now));
    // Show the TVs' channels here too.
    const have = new Set((L.live_favorites || []).map(favKey));
    const add = [...ids].map((x) => "#" + x).filter((x) => !have.has(x) && now[x.slice(1)] !== false);
    if (add.length) { L.live_favorites = [...(L.live_favorites || []), ...add]; savePlists(); redraw(); }
  }
  function toggleFav(i) {
    const ch = st.list && st.list[i]; if (!ch) return;
    const pid = S.profile || "p1", k = favKey(ch.url);
    const L = S.plists[pid] || (S.plists[pid] = { watchlist: [], favorites: [], continue: [], ts: 0 });
    const cur = Array.isArray(L.live_favorites) ? L.live_favorites : [];
    const on = !cur.some((u) => favKey(u) === k);
    L.live_favorites = on ? [...cur, ch.url] : cur.filter((u) => favKey(u) !== k);
    L.live_fav_at = Date.now();
    savePlists();
    // Change only this channel in the shared list, so channels a TV added since this phone looked are kept.
    const num = /^#\d+$/.test(k) ? k.slice(1) : "";
    if (num) { LS.set(FAV_TODO(pid), JSON.stringify({ ...favTodo(pid), [num]: on })); syncFavs(pid); }
    toast(on ? "★ " + ch.name + " added to Favorites" : ch.name + " removed from Favorites", "ok");
    if (S.link) relaySend({ cmd: "live_fav", profile: pid, url: ch.url, on, ts: Date.now() }).catch(() => {});
    drawGrid(true);
  }
  // ---------- program guide: what's on now and next, per channel (the provider's app API, a few at a time) ----------
  const EPG = new Map(); // stream id -> { at, list: [{ title, start, end }], failed }
  const pending = new Set(), queue = [];
  let busy = 0, io = null;
  const EPG_TTL = 15 * 60000, EPG_RETRY = 90000; // a failed fetch is tried again after 90 s, not 15 minutes
  // Guide rows already fetched survive app launches (15-minute TTL), per playlist. Only the scope hash is
  // stored, never the playlist address. At most EPG_MAX channels, newest first.
  const EPG_KEY = "mcdtv_web_epg", EPG_MAX = 300;
  let epgScope = "", epgSaveT = 0;
  function scopeOf(url) { let h = 5381; for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0; return h.toString(36) + "." + url.length; }
  function epgRestore(url) {
    const scope = scopeOf(String(url || ""));
    if (scope === epgScope) return;
    epgScope = scope; EPG.clear();
    try {
      const j = JSON.parse(localStorage.getItem(EPG_KEY) || "null");
      if (!j || j.scope !== scope || !j.rows) return;
      const now = Date.now();
      for (const [sid, r] of Object.entries(j.rows)) {
        if (!r || !(now - r.at < EPG_TTL) || !Array.isArray(r.list)) continue;
        EPG.set(sid, { at: r.at, list: r.list.filter((p) => p && p.title && p.end > now - EPG_BACK) });
      }
    } catch {}
  }
  function epgSave() {
    clearTimeout(epgSaveT);
    epgSaveT = setTimeout(() => {
      if (!epgScope) return;
      const now = Date.now();
      const rows = [...EPG.entries()].filter(([, c]) => !c.failed && now - c.at < EPG_TTL).sort((a, b) => b[1].at - a[1].at).slice(0, EPG_MAX);
      const out = {};
      for (const [sid, c] of rows) out[sid] = { at: c.at, list: c.list.filter((p) => p.end > now - EPG_BACK).slice(0, 10).map((p) => ({ ...p, desc: (p.desc || "").slice(0, 120) })) };
      try { localStorage.setItem(EPG_KEY, JSON.stringify({ scope: epgScope, rows: out })); }
      catch { try { localStorage.removeItem(EPG_KEY); } catch {} }
    }, 2000);
  }
  const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  // A channel's listings not yet over. Rows keep the last 3 hours too: a West feed (ch.shift) reads its East twin's
  // listings 3 hours later, so the East show that ended 2 hours ago is on the West feed now.
  const EPG_BACK = 3 * 3600000;
  function epgList(ch, c) {
    if (!c || c.failed || !c.list) return [];
    const now = Date.now(), sh = (ch && ch.shift) || 0;
    return sh ? c.list.map((p) => ({ ...p, start: p.start + sh, end: p.end + sh })).filter((p) => p.end > now) : c.list.filter((p) => p.end > now);
  }
  function b64(s) { try { return new TextDecoder().decode(Uint8Array.from(atob(String(s || "")), (c) => c.charCodeAt(0))); } catch { return String(s || ""); } }
  // ---------- extra guide for free streaming channels (the TV's data/GuideExtra.kt, same rules) ----------
  // The provider's guide often has nothing for the free streaming channels in a playlist ("RK: Law & Crime",
  // "PRIME: Universal Crime"). i.mjh.nz publishes the Roku Channel and Plex free channel guides as XMLTV, rebuilt
  // about every hour; the maintainer's GitHub copy allows browsers. A channel is matched by name without its lineup
  // tag, and only a channel with no guide of its own gets one ("x<n>:<id>" guide ids). Read as a stream, so a 37 MB
  // file never sits in memory whole.
  const GX_BASE = "https://raw.githubusercontent.com/matthuisman/i.mjh.nz/master/";
  const GX_SRC = [GX_BASE + "Roku/all.xml.gz", GX_BASE + "Plex/us.xml.gz"];
  const GX_TTL = 6 * 3600000, GX_RETRY = 10 * 60000, GX_WINDOW = 8 * 3600000;
  const GXP = new Map(); // "x<n>:<id>" -> programmes on now or in the next 8 hours
  let gxAt = 0, gxFailAt = 0, gxKey = "", gxBusy = null;
  const gxSid = (sid) => /^x\d+:/.test(String(sid || ""));
  /** Settings > Playback > Live TV guide. On unless this device turned it off (key GX_OFF = "1"). */
  const gxOn = () => LS.get(GX_OFF) !== "1";
  /** Turned off: every channel the extra guide filled goes back to no guide, at once. */
  function gxClear() {
    gxAt = 0; gxFailAt = 0; gxKey = "";
    if (st.list) for (const ch of st.list) if (gxSid(ch.sid)) ch.sid = "";
    for (const k of [...EPG.keys()]) if (gxSid(k)) EPG.delete(k);
    GXP.clear(); st.gx = null;
    epgSave(); redraw(); homeSoon();
  }
  function gxCore(s) {
    s = s.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").toLowerCase().replace(/&/g, " and ")
      .replace(/\b(?:hd|fhd|uhd|sd|4k|raw|east|eastern|backup|hevc|1080p|720p|60fps|us|usa|feed|stream)\b/g, " ").replace(/[^a-z0-9+]+/g, "");
    if (!s) return [];
    const a = s.replace(/^the/, "");
    return [...new Set([s, a, a.replace(/(?:channel|network|tv)$/, "")])].filter((k) => k.length >= 3);
  }
  const GX_RAISED = /[\u02B0-\u02FF\u1D00-\u1DBF\u2070-\u209F]/g;
  /** "PRIME: CHAOS ON CAM BY A&E ᴿᴬᵂ" -> ["chaosoncambyaande"]. */
  function gxPlaylistKeys(n) { let s = String(n || "").replace(GX_RAISED, ""); for (let k = 0; k < 2; k++) s = s.replace(/^\s*[A-Za-z0-9&+.' ]{1,12}[|:]\s*/, ""); return gxCore(s); }
  /** A guide's display name; its own colon stays ("MGM Presents: Horror"). */
  const gxSourceKeys = (n) => gxCore(String(n || "").replace(GX_RAISED, ""));
  function gxUn(s) {
    return s.indexOf("&") < 0 ? s : s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => e === "amp" ? "&" : e === "lt" ? "<" : e === "gt" ? ">" : e === "quot" ? '"' : e === "apos" ? "'"
      : e[1] === "x" || e[1] === "X" ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(+e.slice(1)));
  }
  /** "20261029220000 +0000" -> epoch ms, or 0. */
  function gxTime(s) {
    const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-]\d{4})?/.exec(String(s || "")); if (!m) return 0;
    let t = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    if (m[7]) t -= (+m[7].slice(1, 3) * 60 + +m[7].slice(3, 5)) * (m[7][0] === "-" ? -1 : 1) * 60000;
    return t;
  }
  const gxAttr = (el, a) => { const m = new RegExp(" " + a + '="([^"]*)"').exec(el); return m ? gxUn(m[1]) : ""; };
  const gxTag = (el, t) => { const m = new RegExp("<" + t + "[^>]*>([^<]*)</" + t + ">").exec(el); return m ? gxUn(m[1]).trim() : ""; };
  /** One XMLTV file: channels wanted by name key -> guide id -> programmes in the window. */
  async function gxRead(url, want, now) {
    const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!r.ok || !r.body) throw new Error("guide");
    const rd = r.body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
    const ids = new Set(), out = new Map(), until = now + GX_WINDOW;
    let buf = "";
    // Next "<channel" / "<programme" in buf (-1: none before cTo / pTo), kept so a tag that stopped appearing
    // is not searched for through the whole buffer again for every programme.
    let cAt = -1, cTo = 0, pAt = -1, pTo = 0;
    const find = (tag, at, to, from) => at >= from ? [at, to] : ((i) => [i, i < 0 ? buf.length : i])(buf.indexOf(tag, Math.max(from, to - tag.length)));
    for (;;) {
      const { value, done } = await rd.read();
      if (value) buf += value;
      let cut = 0;
      for (;;) {
        [cAt, cTo] = find("<channel", cAt, cTo, cut); [pAt, pTo] = find("<programme", pAt, pTo, cut);
        const c = cAt, p = pAt;
        const s = c < 0 ? p : p < 0 ? c : Math.min(c, p);
        if (s < 0) { cut = Math.max(cut, buf.length - 12); break; }
        const ch = s === c, close = ch ? "</channel>" : "</programme>";
        const e = buf.indexOf(close, s); if (e < 0) { cut = s; break; }
        const el = buf.slice(s, e + close.length); cut = e + close.length;
        if (!/^<(?:channel|programme)[\s>]/.test(el)) continue;
        if (ch) {
          const id = gxAttr(el, "id"); if (!id) continue;
          for (const m of el.matchAll(/<display-name[^>]*>([^<]*)<\/display-name>/g)) {
            if (gxSourceKeys(gxUn(m[1])).some((k) => want.has(k))) { ids.add(id); out.set(id, { keys: gxSourceKeys(gxUn(m[1])), list: [] }); break; }
          }
        } else {
          const id = gxAttr(el, "channel"); if (!ids.has(id)) continue;
          const start = gxTime(gxAttr(el, "start")), end = gxTime(gxAttr(el, "stop"));
          if (!start || !end || end <= now || start >= until) continue;
          const d = gxTag(el, "desc");
          out.get(id).list.push({ title: gxTag(el, "title") || "Untitled", desc: d.slice(0, 200), start, end });
        }
      }
      buf = buf.slice(cut);
      if (cAt >= 0) cAt -= cut; if (pAt >= 0) pAt -= cut;
      cTo = Math.max(0, cTo - cut); pTo = Math.max(0, pTo - cut);
      if (done) break;
    }
    return out;
  }
  /** Loads the extra guide (6 h) and gives it to every channel that has no guide of its own. */
  function gxLoad() {
    if (!gxOn()) return null;
    if (gxBusy || st.status !== "ok" || !st.list || !("DecompressionStream" in window) || !("TextDecoderStream" in window)) return gxBusy;
    const now = Date.now();
    if (gxKey === st.key && (now - gxAt < GX_TTL || now - gxFailAt < GX_RETRY)) { gxApply(); return null; }
    const key = st.key;
    gxBusy = (async () => {
      const want = new Map(); // name key -> channel indexes with no guide
      st.list.forEach((ch, i) => { if (!ch.sid || gxSid(ch.sid)) for (const k of gxPlaylistKeys(ch.raw)) (want.get(k) || want.set(k, []).get(k)).push(i); });
      const found = new Map(); let any = false;
      for (let n = 0; n < GX_SRC.length && want.size; n++) {
        let got; try { got = await gxRead(GX_SRC[n], want, Date.now()); } catch { continue; }
        for (const [id, x] of got) {
          if (!x.list.length) continue;
          const sid = "x" + n + ":" + id;
          x.list.sort((a, b) => a.start - b.start); GXP.set(sid, x.list); any = true;
          for (const k of x.keys) { const idx = want.get(k); if (!idx) continue; for (const i of idx) if (!found.has(i)) found.set(i, sid); want.delete(k); }
        }
      }
      if (st.key !== key) return;
      gxKey = key;
      if (!any) { gxFailAt = Date.now(); return; }
      gxAt = Date.now(); st.gx = found;
      gxApply();
    })().catch(() => { gxFailAt = Date.now(); gxKey = key; }).finally(() => { gxBusy = null; });
    return gxBusy;
  }
  function gxApply() {
    if (!st.gx || !st.list) return;
    const now = Date.now();
    for (const [i, sid] of st.gx) {
      const ch = st.list[i]; if (!ch || (ch.sid && !gxSid(ch.sid))) continue;
      ch.sid = sid;
      EPG.set(sid, { at: now, list: (GXP.get(sid) || []).filter((p) => p.end > now) });
    }
    redraw(); homeSoon();
  }
  async function fetchEpg(sid) {
    if (gxSid(sid)) { const now = Date.now(); EPG.set(sid, { at: now, list: (GXP.get(sid) || []).filter((p) => p.end > now) }); return; }
    const x = st.xt; if (!x) return;
    // The full guide table (the short guide on many providers skips the show on now). Through the relay it is
    // trimmed to the next six hours; read directly, it is trimmed here.
    const api = `${x.base}/player_api.php?username=${encodeURIComponent(x.user)}&password=${encodeURIComponent(x.pass)}&action=get_simple_data_table&stream_id=${encodeURIComponent(sid)}`;
    const get = st.epgGet === getViaRelay ? (u, ms) => getViaRelay(u, ms, "&window=1") : (st.epgGet || getText);
    let list = [], failed = false;
    try {
      const j = JSON.parse(await get(api, 25000));
      const now = Date.now();
      list = ((j && j.epg_listings) || []).map((e) => ({ title: b64(e.title).trim(), desc: b64(e.description).trim().slice(0, 200), start: (+e.start_timestamp || 0) * 1000, end: (+e.stop_timestamp || 0) * 1000 }))
        .filter((p) => p.title && p.start && p.end > p.start && p.end > now - EPG_BACK && p.start < now + 6 * 3600000).sort((a, b) => a.start - b.start);
    } catch { failed = true; }
    EPG.set(sid, { at: Date.now(), list, failed });
    if (!failed) epgSave();
  }
  function pump() {
    while (busy < 4 && queue.length) {
      const sid = queue.shift();
      busy++;
      fetchEpg(sid).finally(() => { busy--; pending.delete(sid); paint(sid); homeSoon(); pump(); });
    }
  }
  function want(sid) {
    if (!sid || (!st.xt && !gxSid(sid)) || pending.has(sid)) return;
    const c = EPG.get(sid);
    if (c && Date.now() - c.at < (c.failed ? EPG_RETRY : EPG_TTL)) return;
    pending.add(sid); queue.push(sid); pump();
  }
  /** All games in the schedules already loaded (no new requests). */
  const allGames = () => Object.values(SCHED).flatMap((x) => x.games || []);
  /** No real guide: the event channel's own title, else the live or next game on its network. */
  function fallback(ch, now) {
    return eventProg(ch.raw, ch.group, now) || gameProg(ch.net == null ? (ch.net = netOf(ch.raw)) : ch.net, allGames(), now);
  }
  function guideHtml(ch) {
    const now = Date.now();
    const real = !!(ch.sid && (st.xt || gxSid(ch.sid)));
    const c = real ? EPG.get(ch.sid) : null;
    const l = c ? epgList(ch, c) : [];
    let cur = l.find((p) => p.start <= now && p.end > now) || null, nxt = l.find((p) => p.start > now) || null;
    if (!cur && !nxt) { const fb = fallback(ch, now); if (fb) { if (fb.untimed || fb.start <= now) cur = fb; else nxt = fb; } }
    if (!cur && !nxt) return [`<small>${real && !c ? "Loading guide&#8230;" : l.length ? "Nothing listed right now" : "No guide for this channel"}</small>`, ""];
    const pct = cur && !cur.untimed ? Math.max(0, Math.min(100, ((now - cur.start) / (cur.end - cur.start)) * 100)) : 0;
    // Wrapping up (last 30 minutes): what starts next, right under it (phones hide the NEXT column).
    const left = cur ? Math.round((cur.end - now) / 60000) : 0;
    const upNext = cur && nxt && left <= 30 ? `<small class="lv-up"><span class="lv-tag">Up next</span>${clock(nxt.start)} ${esc(nxt.title)}${left > 0 ? ` <span class="muted">(in ${left} min)</span>` : ""}</small>` : "";
    const when = (p) => p.untimed ? "Live event" : `${clock(p.start)} to ${clock(p.end)}`;
    return [
      cur ? `<span class="t"><span class="lv-tag">Now</span>${esc(cur.title)}</span><small>${when(cur)}</small>${cur.untimed ? "" : `<div class="lv-bar"><i style="width:${pct.toFixed(0)}%"></i></div>`}${upNext}`
        : `<small>Starts ${clock(nxt.start)}</small>`,
      nxt ? `<small><span class="lv-tag" style="color:var(--muted)">Next</span>${clock(nxt.start)}</small><span class="t">${esc(nxt.title)}</span>` : "",
    ];
  }
  function paintRow(row) {
    const ch = st.list && st.list[+row.dataset.idx]; if (!ch) return;
    const [now, next] = guideHtml(ch);
    const a = $(".lv-now", row), b = $(".lv-next", row);
    if (a) a.innerHTML = now;
    if (b) b.innerHTML = next;
  }
  function paint(sid) { $$(`.lv-row[data-sid="${CSS.escape(String(sid))}"]`).forEach(paintRow); }
  // Shows end while the page is open: every 15 s the rows on screen move to what is on now, and ask for a newer guide
  // when theirs is old.
  setInterval(() => {
    if (document.hidden || st.status !== "ok" || !$("#lvGrid")) return;
    const f = $("#lvGrid").getBoundingClientRect();
    if (f.bottom < 0) return;
    for (const r of $$("#lvGrid .lv-row")) { const b = r.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight) continue; paintRow(r); if (st.xt && r.dataset.sid) want(r.dataset.sid); }
    if ($("#lvHome") && Date.now() - homeAt > 60000) homeSoon();
  }, 15000);
  /** Rows with no guide of their own, after a schedule arrives (the network's game can fill them now). */
  function paintNoGuide() {
    $$(".lv-row").forEach((row) => { const ch = st.list && st.list[+row.dataset.idx]; const c = ch && ch.sid && EPG.get(ch.sid); if (ch && (!ch.sid || !st.xt || (c && !epgList(ch, c).length))) paintRow(row); });
  }
  function row(i, f, label, gid) {
    const ch = st.list[i];
    const ini = esc(initial(ch.name));
    const logo = ch.logo && !mixedBlocked(ch.logo)
      ? `<img loading="lazy" decoding="async" src="${esc(ch.logo)}" alt="" referrerpolicy="no-referrer" onerror="this.nextElementSibling.hidden=false;this.remove()"><span class="ini" hidden>${ini}</span>`
      : `<span class="ini">${ini}</span>`;
    const [now, next] = guideHtml(ch);
    const fav = f.has(favKey(ch.url));
    return `<button class="lv-row" type="button" data-act="live" data-idx="${i}"${gid ? ` data-g="${esc(gid)}"` : ""} data-sid="${esc(ch.sid || "")}" title="${esc(label || ch.name)}">
      <span class="lv-logo">${logo}</span>
      <span class="lv-nm"><b>${esc(label || ch.name)}</b><span class="lv-star${fav ? " on" : ""}" role="button" tabindex="0" data-act="livefav" data-idx="${i}" aria-label="${fav ? "Remove from" : "Add to"} favorites">${fav ? "&#9733;" : "&#9734;"}</span>${st.ext && isPhoneApple && !hereOn() && hereUrl(ch.url) ? `<span class="lv-here" role="button" tabindex="0" data-act="livehere" data-idx="${i}" aria-label="Play ${esc(ch.name)} here">Play here</span>` : ""}</span>
      <span class="lv-now">${now}</span><span class="lv-next">${next}</span></button>`;
  }
  function watchRows(g) {
    if (io) io.disconnect();
    if (!st.xt || !("IntersectionObserver" in window)) return;
    io = new IntersectionObserver((ents) => {
      for (const e of ents) if (e.isIntersecting) { io.unobserve(e.target); want(e.target.dataset.sid); }
    }, { rootMargin: "300px 0px" });
    $$(".lv-row[data-sid]", g).forEach((r) => { if (r.dataset.sid) io.observe(r); });
  }
  /** The first rows load their guide right away (no wait for the scroll watcher, which pauses in background tabs). */
  function wantFirst(g) {
    if (!st.xt) return;
    $$(".lv-row[data-sid]", g).filter((r) => r.dataset.sid).slice(0, 16).forEach((r) => want(r.dataset.sid));
  }

  // ---------- Games: this week's games by league, with the channels showing each (like the TV's Games block) ----------
  // Same leagues and schedule source as the TV (data/Games.kt): ESPN's public scoreboard. Channels are matched by
  // team names in the channel name, then by the networks carrying the game (your favorites first, so local
  // affiliates you starred win), then the league's own channels (RedZone, NFL Network...).
  const LEAGUES = [
    { id: "NFL", label: "NFL Games", path: "football/nfl", weekly: true, extra: "", months: [9, 10, 11, 12, 1, 2], sport: "football", league: ["nfl redzone", "redzone", "red zone", "nfl network", "sunday ticket", "nfl game pass"] },
    { id: "NCAAF", label: "College Football", path: "football/college-football", weekly: true, extra: "&groups=80", months: [8, 9, 10, 11, 12, 1], sport: "football", league: ["sec network", "acc network", "big ten network", "btn", "espnu", "cbs sports network", "longhorn network"] },
    { id: "NBA", label: "NBA", path: "basketball/nba", months: [10, 11, 12, 1, 2, 3, 4, 5, 6], sport: "basketball", league: ["nba tv", "nba league pass", "league pass"] },
    { id: "MLB", label: "MLB", path: "baseball/mlb", months: [3, 4, 5, 6, 7, 8, 9, 10], sport: "baseball", league: ["mlb network", "mlb tv", "big inning", "extra innings"] },
    { id: "NHL", label: "NHL", path: "hockey/nhl", months: [10, 11, 12, 1, 2, 3, 4, 5, 6], sport: "hockey", league: ["nhl network", "center ice"] },
    { id: "WNBA", label: "WNBA", path: "basketball/wnba", months: [5, 6, 7, 8, 9, 10], sport: "basketball", league: ["wnba"] },
    { id: "MLS", label: "MLS", path: "soccer/usa.1", months: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], sport: "soccer", league: ["mls season pass"] },
    { id: "EPL", label: "Premier League", path: "soccer/eng.1", months: [8, 9, 10, 11, 12, 1, 2, 3, 4, 5], sport: "soccer", league: ["premier league", "epl"] },
  ];
  const ESPN = "https://site.api.espn.com/apis/site/v2/sports/";
  // Where a network's game feed can be: sports channels and local affiliates (not Fox News, ABC News Live...).
  // "NZ: SKY ESPN 2", "UK | Sky Sports": another country's channel, not the US network.
  const foreign = (raw) => /^\s*(nz|uk|gb|au|ca|can|mx|es|fr|de|it|ar|br|pt|nl|ie|in|za|ph|latam|lat)\s*[:|]/i.test(raw);
  const NET_SECS = new Set(["Sports", "Local", "Events & PPV", "Entertainment", "Other"]);
  // Game lines (data/Odds.kt on the TV): the scoreboard's top book before the game, ESPN core odds'
  // "DraftKings - Live Odds" (provider 200) during it, at most once per 30 s per live game on screen.
  // Information only: no bets, no betting links, never on the Kids profile.
  const ODDS = (() => {
    const am = (v) => { if (v == null || v === "") return ""; const t = String(v).trim(); if (/^(even|ev)$/i.test(t)) return "EVEN"; const d = +t; if (!isFinite(d) || d === 0) return ""; const n = Math.round(d); return n > 0 ? "+" + n : String(n); };
    const ln = (v, signed) => { if (v == null) return ""; const t = String(v).trim().replace(/^[ouOU]/, ""); if (!t || t === "null") return ""; if (/^(pk|pick)$/i.test(t)) return "PK"; const d = +t; if (!isFinite(d)) return ""; if (!signed) return String(d); return d === 0 ? "PK" : d > 0 ? "+" + d : String(d); };
    const flip = (x) => !x ? "" : x === "PK" ? "PK" : x[0] === "-" ? "+" + x.slice(1) : x[0] === "+" ? "-" + x.slice(1) : "-" + x;
    const num = (x) => x === "" ? null : x === "PK" ? 0 : x === "EVEN" ? 100 : +x;
    const implied = (x) => { const a = num(x); return a == null || !isFinite(a) ? null : a >= 100 ? 100 / (a + 100) : a <= -100 ? -a / (-a + 100) : null; };
    function win(o) { const a = implied(o.awayMl), h = implied(o.homeMl); if (a == null || h == null) return null; const d = o.drawMl ? implied(o.drawMl) || 0 : 0; const sum = a + h + d; const away = Math.round(a / sum * 100), draw = Math.round(d / sum * 100); return { away, draw, home: 100 - away - draw }; }
    const empty = (o) => !o.homeSpread && !o.awaySpread && !o.total && !(o.homeMl && o.awayMl);
    function fromComp(c) {
      const arr = (c && c.odds) || []; if (!arr.length) return null;
      const o = arr.slice().sort((x, y) => ((y.provider || {}).priority || 0) - ((x.provider || {}).priority || 0))[0];
      const cur = (m, side, k) => (((o[m] || {})[side] || {}).close || {})[k], op = (m, side, k) => (((o[m] || {})[side] || {}).open || {})[k];
      let hs = ln(cur("pointSpread", "home", "line"), true), as = ln(cur("pointSpread", "away", "line"), true);
      if (!hs && o.spread != null) hs = ln(o.spread, true); if (!as && hs) as = flip(hs); if (!hs && as) hs = flip(as);
      let tot = ln(cur("total", "over", "line"), false); if (!tot && o.overUnder != null) tot = ln(o.overUnder, false);
      const r = { live: false, provider: (o.provider || {}).displayName || (o.provider || {}).name || "", homeSpread: hs, awaySpread: as,
        homeSpreadPrice: am(cur("pointSpread", "home", "odds")), awaySpreadPrice: am(cur("pointSpread", "away", "odds")), total: tot,
        overPrice: am(cur("total", "over", "odds")), underPrice: am(cur("total", "under", "odds")),
        homeMl: am(cur("moneyline", "home", "odds")) || am((o.homeTeamOdds || {}).moneyLine), awayMl: am(cur("moneyline", "away", "odds")) || am((o.awayTeamOdds || {}).moneyLine),
        drawMl: am(cur("moneyline", "draw", "odds")) || am((o.drawOdds || {}).moneyLine), openHomeSpread: ln(op("pointSpread", "home", "line"), true), openTotal: ln(op("total", "over", "line"), false) };
      return empty(r) ? null : r;
    }
    function fromCore(j) {
      const it = ((j && j.items) || []).find((x) => x.provider && (String(x.provider.id) === "200" || /live/i.test(x.provider.name || ""))); if (!it) return null;
      const h = it.homeTeamOdds || {}, a = it.awayTeamOdds || {}, cur = it.current || {};
      const tc = (t, k) => ((t.current || {})[k] || {}).american;
      let hs = ln(tc(h, "pointSpread"), true), as = ln(tc(a, "pointSpread"), true); if (!as && hs) as = flip(hs); if (!hs && as) hs = flip(as);
      const r = { live: true, provider: String((it.provider || {}).name || "").split(" - ")[0], homeSpread: hs, awaySpread: as,
        homeSpreadPrice: am(tc(h, "spread")), awaySpreadPrice: am(tc(a, "spread")), total: ln((cur.total || {}).american, false) || ln(it.overUnder, false),
        overPrice: am((cur.over || {}).american), underPrice: am((cur.under || {}).american), homeMl: am(tc(h, "moneyLine")) || am(h.moneyLine), awayMl: am(tc(a, "moneyLine")) || am(a.moneyLine),
        drawMl: am((cur.draw || {}).american) || am((it.drawOdds || {}).moneyLine), openHomeSpread: ln(((h.open || {}).pointSpread || {}).american, true), openTotal: ln(((it.open || {}).total || {}).american, false) };
      return empty(r) ? null : r;
    }
    const pay = (x) => { const v = num(x); return v == null ? null : v >= 100 ? v : v <= -100 ? 10000 / -v : null; };
    const tick = (b, a) => { const pb = pay(b), pa = pay(a); return pb == null || pa == null || pa === pb ? 0 : pa > pb ? 1 : -1; };
    const LIVE = new Map(); // game id -> { o, ticks, at }
    async function refresh(g) {
      const e = LIVE.get(g.id); if (e && (e.busy || Date.now() - e.at < 30000)) return false;
      const ent = e || { o: null, ticks: {}, at: 0 }; ent.busy = true; LIVE.set(g.id, ent);
      try {
        const [sport, league] = g.L.path.split("/");
        const r = await fetch(`https://sports.core.api.espn.com/v2/sports/${sport}/leagues/${league}/events/${g.eid}/competitions/${g.eid}/odds`);
        ent.at = Date.now(); if (!r.ok) return false;
        const o = fromCore(await r.json()); if (!o) return false;
        const b = ent.o; ent.ticks = b ? { awaySpread: b.awaySpread === o.awaySpread ? tick(b.awaySpreadPrice, o.awaySpreadPrice) : 0, homeSpread: b.homeSpread === o.homeSpread ? tick(b.homeSpreadPrice, o.homeSpreadPrice) : 0,
          over: b.total === o.total ? tick(b.overPrice, o.overPrice) : 0, under: b.total === o.total ? tick(b.underPrice, o.underPrice) : 0, awayMl: tick(b.awayMl, o.awayMl), homeMl: tick(b.homeMl, o.homeMl), drawMl: tick(b.drawMl, o.drawMl) } : {};
        const changed = !b || JSON.stringify(b) !== JSON.stringify(o); ent.o = o; return changed;
      } catch (_) { ent.at = Date.now(); return false; } finally { ent.busy = false; }
    }
    return { fromComp, fromCore, win, implied, refresh, live: (id) => (LIVE.get(id) || {}), tick };
  })();
  const SCHED = {}; // league id -> { at, games: [...], week }
  const inSeason = (L) => L.months.includes(new Date().getMonth() + 1);
  const ymd = (d) => d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  function parseGames(j, L) {
    const out = [];
    for (const e of j.events || []) {
      const c = (e.competitions || [])[0]; if (!c) continue;
      const side = (ha) => { const t = (c.competitors || []).find((x) => x.homeAway === ha); if (!t || !t.team) return null;
        const tm = t.team; return { name: tm.displayName || "", short: tm.shortDisplayName || tm.name || "", nick: tm.name || tm.shortDisplayName || "", loc: tm.location || "", abbr: tm.abbreviation || "", logo: tm.logo || "", score: t.score && typeof t.score === "object" ? t.score.displayValue : t.score || "", rank: (t.curatedRank && t.curatedRank.current <= 25) ? t.curatedRank.current : 0 }; };
      const home = side("home"), away = side("away"); if (!home || !away) continue;
      const st2 = ((e.status || c.status || {}).type) || {};
      const casts = [...new Set([...(c.broadcasts || []).flatMap((b) => b.names || []), ...(c.geoBroadcasts || []).map((b) => b.media && b.media.shortName).filter(Boolean)])];
      out.push({ id: L.id + ":" + e.id, eid: e.id, L, state: st2.state || "pre", detail: st2.shortDetail || "", start: Date.parse(e.date || c.date || "") || 0, tbd: (c.timeValid ?? e.timeValid) === false, home, away, casts, odds: ODDS.fromComp(c) });
    }
    return { games: out, week: j.week && j.week.number };
  }
  async function loadLeague(L, quick) {
    const c = SCHED[L.id];
    // Live, or due to start: scores and the change to LIVE are a minute old at most.
    const busy = c && c.games.some((g) => g.state === "in" || (g.state === "pre" && Math.abs(g.start - Date.now() + 36e5) < 39e5));
    // A counts-only copy (quick) is not enough once the league is opened: then load the full week.
    if (c && (quick || !c.quick) && Date.now() - c.at < (busy ? 60000 : 600000)) return c;
    const urls = [];
    if (L.weekly) urls.push(`${ESPN}${L.path}/scoreboard?limit=300${L.extra}`);
    for (let k = L.weekly ? 0 : -1; !(quick && L.weekly) && k <= (quick ? 0 : L.weekly ? 1 : 3); k++) { if (quick && k < 0) continue; const d = new Date(); d.setDate(d.getDate() + k); urls.push(`${ESPN}${L.path}/scoreboard?limit=300&dates=${ymd(d)}${L.extra || ""}`); }
    const res = await Promise.all(urls.map((u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    // Every request failed: keep the schedule already here and ask again in a minute.
    if (!res.some(Boolean) && c && c.games.length) { c.at = Date.now() - (busy ? 0 : 540000); return c; }
    const byId = new Map(); let week = null;
    for (const j of res) { if (!j) continue; const p = parseGames(j, L); week = week || p.week; for (const g of p.games) byId.set(g.id, g); }
    const today0 = new Date(); today0.setHours(0, 0, 0, 0);
    const games = [...byId.values()].filter((g) => !(g.state === "post" && g.start < today0.getTime() - (L.weekly ? 4 * 864e5 : 0))).sort((a, b) => a.start - b.start);
    return (SCHED[L.id] = { at: res.some(Boolean) ? Date.now() : Date.now() - 540000, games, week, ok: res.some(Boolean), quick: !!quick });
  }
  const words = (t) => String(t || "").toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9+]+/).filter(Boolean);
  const PQ = new Map();
  function hasPhrase(w, p) { let q = PQ.get(p); if (!q) PQ.set(p, (q = words(p))); if (!q.length) return false; for (let i = 0; i + q.length <= w.length; i++) { let ok = true; for (let k = 0; k < q.length; k++) if (w[i + k] !== q[k]) { ok = false; break; } if (ok) return true; } return false; }
  const OTHER_SPORT = { football: /\b(nba|mlb|nhl|wnba|baseball|basketball|hockey|soccer|mls|premier)\b/, basketball: /\b(nfl|ncaaf|mlb|nhl|football|baseball|hockey|soccer|redzone)\b/, baseball: /\b(nfl|ncaaf|nba|nhl|football|basketball|hockey|soccer|redzone)\b/, hockey: /\b(nfl|ncaaf|nba|mlb|football|basketball|baseball|soccer|redzone)\b/, soccer: /\b(nfl|ncaaf|nba|mlb|nhl|basketball|baseball|hockey|redzone)\b/ };
  // "CBS" is not "CBS Sports Network", "FOX" is not "FOX Sports 1", "ESPN" is not "ESPN 2" or "ESPN U".
  const OTHER_NET = new Set(["sports", "sport", "news", "business", "deportes", "soccer", "weather", "u", "2", "3", "plus", "+", "classic"]);
  function netPhrase(w, p) {
    const q = words(p); if (q.length !== 1) return hasPhrase(w, p);
    return w.some((x, i) => x === q[0] && !OTHER_NET.has(w[i + 1]));
  }
  // ESPN network name -> channel-name phrases.
  const NETS = { CBS: ["cbs"], FOX: ["fox"], NBC: ["nbc"], ABC: ["abc"], ESPN: ["espn"], ESPN2: ["espn2", "espn 2"], ESPNU: ["espnu"], ESPNEWS: ["espnews"], "ESPN+": ["espn plus", "espn+"],
    FS1: ["fs1", "fox sports 1"], FS2: ["fs2", "fox sports 2"], "NFL Net": ["nfl network"], "NFL Network": ["nfl network"], NFLN: ["nfl network"], TNT: ["tnt"], TBS: ["tbs"], truTV: ["trutv", "tru tv"],
    "NBA TV": ["nba tv"], "MLB Network": ["mlb network"], MLBN: ["mlb network"], "NHL Network": ["nhl network"], "SEC Network": ["sec network"], SECN: ["sec network"], "ACC Network": ["acc network"], ACCN: ["acc network"],
    BTN: ["big ten network", "btn"], "Big Ten Network": ["big ten network", "btn"], CBSSN: ["cbs sports network"], "CBS Sports Network": ["cbs sports network"], USA: ["usa network"], Peacock: ["peacock"], "Prime Video": ["prime video", "amazon prime"], Netflix: ["netflix"], "Apple TV": ["apple tv", "mls season pass"] };
  // Words and lower-case text of each channel, worked out once per playlist (16,000 channels: games open fast).
  function chW(i) { const c = st.wc || (st.wc = []); return c[i] || (c[i] = words(st.list[i].raw)); }
  function chT(i) { const c = st.tc || (st.tc = []); return c[i] || (c[i] = (st.list[i].group + " " + st.list[i].raw).toLowerCase()); }
  function channelsFor(g) {
    const list = st.list || [], fav = favs(), out = new Map();
    const other = OTHER_SPORT[g.L.sport];
    const team = (t) => [g.L.sport === "soccer" ? t.short : t.nick, g.L.id === "NCAAF" ? t.loc : ""].filter((x) => x && x.length > 2);
    const A = team(g.away), H = team(g.home);
    const [x, y] = [g.away.abbr, g.home.abbr].map((s) => String(s || "").replace(/[^A-Za-z0-9]/g, ""));
    const abbr = x.length > 1 && y.length > 1 ? new RegExp(`(?:^|[^A-Za-z0-9])(?:${x}\\s*(?:vs?\\.?|at|@|-)\\s*${y}|${y}\\s*(?:vs?\\.?|at|@|-)\\s*${x})(?![A-Za-z0-9])`, "i") : null;
    const others = [...new Set(((SCHED[g.L.id] || {}).games || []).flatMap((x) => [...team(x.away), ...team(x.home)]))].filter((p) => !A.includes(p) && !H.includes(p));
    const both = (t) => { const w = words(t); return A.some((p) => hasPhrase(w, p)) && H.some((p) => hasPhrase(w, p)); };
    const offer = (i, score, why) => { const ch = list[i]; const s = score + (fav.has(favKey(ch.url)) ? 40 : 0) + (/\b(hd|fhd)\b/i.test(ch.raw) ? 1 : 0); const o = out.get(i); if (!o || o.score < s) out.set(i, { i, score: s, why }); };
    list.forEach((ch, i) => {
      const t = chT(i); if (other.test(t)) return;
      const w = chW(i);
      const a = A.some((p) => hasPhrase(w, p)), h = H.some((p) => hasPhrase(w, p));
      if (a && h) { offer(i, 100, "This game"); return; }
      // "NFL 03: PHI @ DAL": both short names with a vs, v, at or @ between them.
      if (abbr && (ch.sec === "Sports" || ch.sec === "Events & PPV") && abbr.test(ch.raw)) { offer(i, 90, "This game"); return; }
      // One team with a vs or at, and no other team of this league in the name ("Eagles vs Giants" is another game).
      if ((a || h) && (ch.sec === "Sports" || ch.sec === "Events & PPV") && /\b(?:vs?|at)\b|@/i.test(ch.raw) && !others.some((p) => hasPhrase(w, p))) offer(i, 55, "This game");
      // The guide names both teams around kickoff (only guides already loaded; no request).
      if (ch.sid && EPG.has(ch.sid) && progsOf(i).some((p) => p.start < g.start + 45 * 60000 && p.end > g.start + 15 * 60000 && both(p.title))) offer(i, 85, "This game");
    });
    g.casts.forEach((b, order) => {
      const phrases = NETS[b] || [b.toLowerCase()];
      const cn = castNet(b);
      const found = [];
      list.forEach((ch, i) => {
        // Huntsville stations carry their network's games even when the name is only the call sign ("WHNT News 19").
        const hr = ch.home == null ? (ch.home = homeRank(ch.raw)) : ch.home;
        if (hr >= 0 && HOME_LOCALS[hr][1] === cn) { found.push(i); return; }
        const w = chW(i); if (!phrases.some((p) => netPhrase(w, p))) return; if (other.test(chT(i))) return; if (!NET_SECS.has(ch.sec) || /\b(news|business|deportes|kids|weather)\b/.test(chT(i))) return; if (foreign(ch.raw)) return; found.push(i);
      });
      found.forEach((i) => offer(i, 60 - order * 5 + (list[i].sid ? 3 : 0) + (list[i].sec === "Local" ? 4 : 0) + (list[i].home >= 0 ? 15 : 0), b));
    });
    const seen = new Set();
    return [...out.values()].sort((x, y) => y.score - x.score || x.i - y.i).filter((x) => { const k = list[x.i].name.toLowerCase().replace(/\b(hd|fhd|sd|4k|uhd)\b/g, "").replace(/\W+/g, ""); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
  }
  function leagueChannels(L) {
    const list = st.list || [], fav = favs(), hits = [];
    list.forEach((ch, i) => { const w = chW(i); const k = L.league.findIndex((p) => hasPhrase(w, p)); if (k >= 0 && (ch.sec === "Sports" || ch.sec === "Events & PPV")) hits.push({ i, s: 100 - k + (fav.has(favKey(ch.url)) ? 50 : 0) }); });
    const seen = new Set();
    return hits.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.i).filter((i) => { const k = list[i].name.toLowerCase().replace(/\W+/g, ""); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
  }
  const dayName = (ms) => { const d = new Date(ms), t = new Date(); t.setHours(0, 0, 0, 0); const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - t) / 864e5); return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday" : d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }); };
  function bookHtml(g) {
    const live = g.state === "in";
    const L = live ? ODDS.live(g.id) : {};
    const o = (L.o) || g.odds; if (!o || isKids() || g.state === "post") return "";
    const t = (L.o && L.ticks) || {};
    const cls = (k) => (t[k] > 0 ? " up" : t[k] < 0 ? " dn" : "");
    const cell = (top, price, k, ml, best) => !top ? `<span class="oc off"><b>OFF</b></span>` : ml ? `<span class="oc ml${best ? " best" : ""}${cls(k)}"><b>${esc(top)}</b></span>` : `<span class="oc${cls(k)}"><b>${esc(top)}</b><i>${esc(price)}</i></span>`;
    const ia = ODDS.implied(o.awayMl) || 0, ih = ODDS.implied(o.homeMl) || 0;
    const row = (tm, sp, spp, spk, tot, totp, totk, ml, mlk, best) => `<span class="gm-team">${tm.logo ? `<img src="${esc(tm.logo)}" alt="" loading="lazy">` : ""}<span>${tm.rank ? `<small>${tm.rank}</small> ` : ""}${esc(tm.short || tm.name)}</span>${live ? `<b>${esc(tm.score)}</b>` : ""}</span>${cell(sp, spp, spk)}${cell(tot, totp, totk)}${cell(ml, "", mlk, true, best)}`;
    const w = ODDS.win(o);
    const when = live ? `<span class="gm-live">Live</span> ${esc(g.detail)}` : g.tbd ? "TBD" : esc(clock(g.start));
    return `<div class="gm-book"><span class="st">${when}<small>${esc(g.casts.slice(0, 2).join(" · "))}</small></span><span class="mh">Spread</span><span class="mh">Total</span><span class="mh">Money</span>
      ${row(g.away, o.awaySpread, o.awaySpreadPrice, "awaySpread", o.total ? "O " + o.total : "", o.overPrice, "over", o.awayMl, "awayMl", ia > ih)}
      ${row(g.home, o.homeSpread, o.homeSpreadPrice, "homeSpread", o.total ? "U " + o.total : "", o.underPrice, "under", o.homeMl, "homeMl", ih >= ia)}
      <div class="gm-foot">${w ? `<span class="bar"><span style="flex:${w.away};background:var(--muted)"></span>${w.draw ? `<span style="flex:${w.draw};background:var(--line)"></span>` : ""}<span style="flex:${w.home};background:var(--accent)"></span></span>
        <span>${esc(g.away.abbr)} ${w.away}%${w.draw ? ` · Draw ${w.draw}%` : ""} · ${esc(g.home.abbr)} ${w.home}%</span>${o.drawMl ? ` <b class="${cls("drawMl").trim()}">Draw ${esc(o.drawMl)}</b>` : ""}` : ""}
        <span class="gm-src${o.live ? " live" : ""}">${o.live ? "Live odds" : esc(o.provider)}</span></div></div>`;
  }
  function gameCard(g) {
    const book = bookHtml(g);
    if (book) {
      const open = view.game === g.id, chans = open ? channelsFor(g) : null;
      return `<div class="gm-card${g.state === "in" ? " live" : ""}${open ? " open" : ""}" data-gid="${esc(g.id)}"><button class="gm-main" type="button" data-act="livegame" data-id="${esc(g.id)}">${book}</button>
      ${open ? `<div class="gm-chans">${chans.length ? `<div class="lv-list">${chans.map((x) => row(x.i, favs())).join("")}</div>` : `<p class="muted">No channel in your playlist names this game. Try ${esc(g.casts[0] || "the league channels")} or search.</p>`}</div>` : ""}</div>`;
    }
    const live = g.state === "in", post = g.state === "post";
    const side = (t) => `<div class="gm-team">${t.logo ? `<img src="${esc(t.logo)}" alt="" loading="lazy">` : ""}<span>${t.rank ? `<small>${t.rank}</small> ` : ""}${esc(t.short || t.name)}</span>${live || post ? `<b>${esc(t.score)}</b>` : ""}</div>`;
    const when = live ? `<span class="gm-live">Live</span> ${esc(g.detail)}` : post ? esc(g.detail || "Final") : g.tbd ? "TBD" : esc(clock(g.start));
    const open = view.game === g.id;
    const chans = open ? channelsFor(g) : null;
    return `<div class="gm-card${live ? " live" : ""}${open ? " open" : ""}" data-gid="${esc(g.id)}"><button class="gm-main" type="button" data-act="livegame" data-id="${esc(g.id)}">
        <div class="gm-teams">${side(g.away)}${side(g.home)}</div>
        <div class="gm-when">${when}<small>${esc(g.casts.join(" · "))}</small></div></button>
      ${open ? `<div class="gm-chans">${chans.length ? `<div class="lv-list">${chans.map((x) => row(x.i, favs())).join("")}</div>` : `<p class="muted">No channel in your playlist names this game. Try ${esc(g.casts[0] || "the league channels")} or search.</p>`}</div>` : ""}</div>`;
  }
  async function drawGames(L) {
    const g = $("#lvGrid"), more = $("#lvMore"); if (!g) return;
    more.classList.add("hidden");
    if (!SCHED[L.id]) g.innerHTML = `<div class="notice"><div class="spinner"></div><p class="muted">Loading ${esc(L.label)}&#8230;</p></div>`;
    const sc = await loadLeague(L).catch(() => null);
    if (view.sec !== "game:" + L.id || view.q || !$("#lvGrid")) return;
    if (!sc || !sc.ok) { g.innerHTML = `<p class="muted">Couldn't load the ${esc(L.label)} schedule. Check your internet and try again.</p>`; return; }
    const lc = leagueChannels(L);
    const byDay = new Map();
    const order = [...sc.games].sort((a, b) => (a.state === "in" ? 0 : a.state === "pre" ? 1 : 2) - (b.state === "in" ? 0 : b.state === "pre" ? 1 : 2) || a.start - b.start);
    for (const x of order) { const k = x.state === "in" ? "Live now" : dayName(x.start); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); }
    const y = window.scrollY;
    // Games first (tap one for the channels showing it), then the league's own channels, as on the TV.
    g.innerHTML = `${sc.week && L.weekly ? `<p class="muted gm-week">Week ${sc.week}</p>` : ""}
      ${[...byDay.entries()].map(([d, gs]) => `<div class="gm-h">${esc(d)}</div><div class="gm-grid${isKids() ? "" : " book"}">${gs.map(gameCard).join("")}</div>`).join("") || `<p class="muted">No ${esc(L.label)} games this week.</p>`}
      ${lc.length ? `<div class="gm-h">League channels</div><div class="lv-list">${lc.slice(0, 8).map((i) => row(i, favs())).join("")}</div>` : ""}`;
    window.scrollTo(0, y);
    watchRows(g); wantFirst(g);
    $$("#lvChips .chip").forEach((b) => b.classList.toggle("on", b.dataset.sec === view.sec));
    liveOddsLoop(L, sc);
    scoresSoon(() => view.sec === "game:" + L.id && !view.q && $("#lvGrid"), () => drawGames(L));
  }
  // Scores refresh by themselves: once a minute while [here] says the page is still open and on screen. The schedule
  // itself is asked for only when it is due (loadLeague: a minute while a game is on, else ten).
  let scoresT = 0;
  function scoresSoon(here, again) {
    clearTimeout(scoresT);
    scoresT = setTimeout(() => {
      if (!here()) return;
      if (document.visibilityState !== "visible" || $("#lvPlayer")) { scoresSoon(here, again); return; }
      again();
    }, 61000);
  }
  // Live lines for the live games on screen: every 30 s while this league stays open; each changed card is redrawn.
  let oddsT = 0, oddsRun = 0;
  function liveOddsLoop(L, sc) {
    clearTimeout(oddsT);
    const my = ++oddsRun; // a loop that was waiting for an answer when a new one started stops there
    if (isKids()) return;
    const sec = "game:" + L.id;
    const tick = async () => {
      if (my !== oddsRun || view.sec !== sec || !$("#lvGrid")) return;
      const live = sc.games.filter((x) => x.state === "in").slice(0, 10);
      for (const gm of live) {
        if (await ODDS.refresh(gm)) { const el = $(`.gm-card[data-gid="${CSS.escape(gm.id)}"]`); if (el && view.sec === sec) el.outerHTML = gameCard(gm); }
      }
      if (live.length && my === oddsRun && view.sec === sec) oddsT = setTimeout(tick, 30000);
    };
    tick();
  }
  async function loadGameCounts() {
    scoresSoon(() => !view.sec && !view.q && $("#lvHome"), loadGameCounts);
    for (const L of LEAGUES.filter((x) => inSeason(x) && HOME_LEAGUES.has(x.id))) {
      loadLeague(L, true).then((sc) => {
        const b = $(`#lvChips .chip[data-sec="game:${L.id}"] span+span`);
        if (b) b.textContent = sc.ok ? String(sc.games.filter((x) => x.state !== "post").length) : "";
        const chip = b && b.closest(".chip"); if (chip && sc.ok && !sc.games.length) chip.remove();
        if (sc.ok) { paintNoGuide(); homeSoon(); }
      }).catch(() => {});
    }
  }
  // ---------- What's on: the default view (LH, the same rows as the TV) ----------
  // My Teams, Live Games, History & Docs, Military, Cyber/AI/Tech and Primetime Entertainment, one tile per network
  // or game; then All Channels, closed until tapped. A tile plays its first feed; the player lists the others.
  const HOME_LEAGUES = new Set(["NFL", "NCAAF", "NBA", "MLB", "NHL"]);
  // Until the TV sends this profile's teams (web_init fav_teams): Dad (p1) follows Philadelphia, like the TV.
  const TEAM_DEFAULTS = { p1: ["NFL:Eagles", "MLB:Phillies", "NHL:Flyers", "NBA:76ers"] };
  function teams() {
    const pid = S.profile || "p1";
    const sent = S.init && Array.isArray(S.init.fav_teams) && (S.init.profile || "p1") === pid ? S.init.fav_teams : null;
    return (sent || TEAM_DEFAULTS[pid] || []).map((x) => { const t = String(x), i = t.indexOf(":"); return i > 0 ? { league: t.slice(0, i), name: t.slice(i + 1) } : null; }).filter(Boolean);
  }
  const homeGames = () => Object.values(SCHED).flatMap((x) => x.games || []).filter((g) => HOME_LEAGUES.has(g.L.id))
    .map((g) => ({ league: g.L.id, id: g.id, state: g.state, start: g.start, detail: g.detail, away: g.away, home: g.home, casts: g.casts }));
  function progsOf(i) { const ch = st.list[i]; const c = ch && ch.sid && (st.xt || gxSid(ch.sid)) ? EPG.get(ch.sid) : null; return c ? epgList(ch, c) : []; }
  function buildHome() {
    const now = Date.now();
    st.home = LH.home({ idx: st.idx, chs: st.chs, progs: progsOf, games: homeGames(), teams: teams(), now, eventOf: (i) => eventProg(st.list[i].raw, st.list[i].group, now) });
    return st.home;
  }
  /** Guides the rows need: one feed per catalog network, plus Philadelphia's station for the broadcast networks. */
  function wantHomeGuides() {
    if (!st.xt || !st.idx) return;
    byKeys(recents()).slice(0, 10).forEach((i) => want(st.list[i].sid));
    const pri = { sports: 0, local: 1, docs: 2, news: 3, ent: 4, movies: 5 };
    const nets = st.idx.list.filter((g) => g.net).sort((a, b) => (pri[a.kind] ?? 9) - (pri[b.kind] ?? 9) || a.net.rank - b.net.rank);
    for (const g of nets) {
      const first = g.feeds.find((i) => st.list[i].sid);
      if (first != null) want(st.list[first].sid);
      const philly = g.feeds.find((i) => st.list[i].sid && st.idx.info[i].id.region === "philly");
      if (philly != null) want(st.list[philly].sid);
    }
  }
  let homeT = 0, homeAt = 0; // homeAt: when What's on was last drawn
  function homeSoon() { clearTimeout(homeT); homeT = setTimeout(() => { if (!view.sec && !view.q && $("#lvHome")) drawHome(true); }, 700); }
  const EMPTY = {
    myteams: () => teams().length ? "No games for your teams in the schedules loaded so far." : "Add your teams on the TV, in Settings > My teams.",
    games: () => "No games on right now in the NFL, college football, MLB, NHL or NBA.",
    docs: () => (st.xt ? (pending.size ? "Checking the guide&#8230;" : "Nothing like this on right now.") : "Needs your provider's program guide."),
    prime: () => "None of these networks are in your playlist.",
  };
  function tileHtml(t, r, n) {
    const ch = t.feeds.length ? st.list[t.feeds[0]] : null;
    const logo = ch && ch.logo && !mixedBlocked(ch.logo) ? `<img loading="lazy" decoding="async" src="${esc(ch.logo)}" alt="" referrerpolicy="no-referrer" style="max-height:22px;max-width:70px;object-fit:contain" onerror="this.remove()">` : "";
    return `<button class="lh-tile${t.live && /^Live/.test(t.badge) ? " live" : ""}${t.mine ? " mine" : ""}" type="button" data-act="lvtile" data-row="${esc(r)}" data-n="${n}"${t.feeds.length ? "" : " disabled"}>
      <span class="lh-badge">${esc(t.badge || "")}&#8203;</span><b>${esc(t.title)}</b><small>${esc(t.sub)}</small>
      <span class="lh-feeds">${logo}${t.feeds.length > 1 ? ` ${t.feeds.length} feeds` : ""}</span></button>`;
  }
  /** The channels last watched on this phone, one tap away. */
  function recentHtml() {
    const ix = byKeys(recents()).slice(0, 10); if (!ix.length) return "";
    return `<section class="lh-row" data-row="recent"><h2>Recently watched</h2><div class="lh-strip">${ix.map((i) => { const p = nowOn(i), ch = st.list[i];
      return `<button class="lh-tile" type="button" data-act="lvrecent" data-idx="${i}"><span class="lh-badge">${p ? "On now" : ""}&#8203;</span><b>${esc(p ? p.title : ch.name)}</b><small>${esc(p ? ch.name : "")}</small></button>`; }).join("")}</div></section>`;
  }
  function azRow(g) {
    const open = view.open === g.id, f = favs();
    const n = g.feeds.length, more = n > 1 ? (open ? "Hide" : n.toLocaleString() + (g.family ? " channels" : " feeds")) : "";
    return `<div class="lh-net">${row(g.feeds[0], f, g.label, g.family ? "" : g.id)}${more ? `<button class="lh-more" type="button" data-act="lvfeeds" data-g="${esc(g.id)}">${more}</button>` : ""}
      ${open ? `<div class="lv-list lh-sub">${g.feeds.slice(0, 300).map((j) => row(j, f, "", g.family ? "" : g.id)).join("")}</div>` : ""}</div>`;
  }
  const MORE_KINDS = ["events", "free", "247", "intl", "other"];
  function azHtml() {
    const L = st.idx.list, k = view.kind || "all", counts = {};
    for (const g of L) counts[g.kind] = (counts[g.kind] || 0) + 1;
    // All = the networks. Folders stay in their own category; events, free, 24/7 and other countries sit behind More.
    const nets = L.filter((g) => !g.family && !MORE_KINDS.includes(g.kind));
    const inMore = MORE_KINDS.includes(k), all = k === "all" && nets.length ? nets : L;
    const items = k === "all" ? all : L.filter((g) => g.kind === k);
    const chip = (id, label, n, on) => `<button class="chip${on ? " on" : ""}" type="button" data-act="lvkind" data-kind="${id}"><span>${esc(label)}</span>${n ? ` <span>${n.toLocaleString()}</span>` : ""}</button>`;
    const has = LH.KINDS.filter(([id]) => counts[id]), rest = has.filter(([id]) => MORE_KINDS.includes(id));
    const top = chip("all", "All", all.length, k === "all") + has.filter(([id]) => !MORE_KINDS.includes(id)).map(([id, label]) => chip(id, label, counts[id], id === k)).join("")
      + (rest.length ? chip(rest[0][0], "More", 0, inMore) : "");
    const sub = inMore ? `<div class="chips">${rest.map(([id, label]) => chip(id, label, counts[id], id === k)).join("")}</div>` : "";
    const end = Math.min(items.length, view.azShown || PAGE);
    view.azShown = end;
    return `<details class="lh-az" id="lvAZ"${view.azOpen ? " open" : ""}><summary><b>All Channels</b><span class="muted">${nets.length.toLocaleString()} networks &#183; ${st.list.length.toLocaleString()} channels</span></summary>
      ${view.azOpen ? `<div class="chips">${top}</div>${sub}
      <div class="lv-list">${items.slice(0, end).map(azRow).join("")}</div>${end < items.length ? `<div class="more"><button class="btn" type="button" data-act="lvazmore">Show more</button></div>` : ""}` : ""}</details>`;
  }
  function drawHome(keepScroll) {
    const g = $("#lvGrid"); if (!g) return;
    const H = buildHome(); homeAt = Date.now();
    const y = window.scrollY;
    // Each row's sideways position, so a guide that arrives does not throw the rows back to the start.
    const left = new Map(keepScroll ? $$("#lvHome .lh-row", g).map((s) => [s.dataset.row, ($(".lh-strip", s) || {}).scrollLeft || 0]) : []);
    const kids = isKids();
    const parts = kids ? [] : H.rows.map((r) => `<section class="lh-row" data-row="${r.id}"><h2>${esc(r.title)}</h2>${r.tiles.length
      ? `<div class="lh-strip">${r.tiles.map((t, n) => tileHtml(t, r.id, n)).join("")}</div>`
      : `<p class="lh-empty">${(EMPTY[r.id] || EMPTY.docs)()}</p>`}</section>`);
    parts.splice(parts.length && H.rows[0].id === "myteams" ? 1 : 0, 0, recentHtml()); // right under your teams
    g.innerHTML = `<div id="lvHome">${parts.join("")}${azHtml()}</div>`;
    if (keepScroll) { window.scrollTo(0, y); $$("#lvHome .lh-row", g).forEach((s) => { const x = left.get(s.dataset.row), el = $(".lh-strip", s); if (x && el) el.scrollLeft = x; }); }
    const d = $("#lvAZ", g);
    if (d) d.addEventListener("toggle", () => { if (view.azOpen !== d.open) { view.azOpen = d.open; drawHome(true); } });
    watchRows(g); wantFirst(g); wantHomeGuides();
    paintChips();
  }
  function drawGrid(keepScroll) {
    const g = $("#lvGrid"), more = $("#lvMore"); if (!g) return;
    if (!view.q && !view.sec && st.idx) { more.classList.add("hidden"); drawHome(keepScroll); return; }
    if (!view.q && String(view.sec).startsWith("game:")) { const L = LEAGUES.find((x) => "game:" + x.id === view.sec); if (L) { drawGames(L); return; } }
    const idx = filtered(), f = favs();
    const end = Math.min(idx.length, view.shown || PAGE);
    view.shown = end;
    const y = window.scrollY;
    g.innerHTML = idx.length ? `<div class="lv-list">${idx.slice(0, end).map((i) => row(i, f)).join("")}</div>`
      : `<p class="muted">${view.q ? "No channels match." : view.sec === "Favorites" ? "No favorite channels yet. Tap &#9734; next to a channel to add it, here or on the TV (&#9776; on the remote)." : view.sec === "Recent" ? "Channels you watch show up here." : "No channels here."}</p>`;
    if (keepScroll) window.scrollTo(0, y);
    more.classList.toggle("hidden", end >= idx.length);
    watchRows(g);
    wantFirst(g);
    paintChips();
  }
  function paintChips() {
    const c = counts();
    $$("#lvChips .chip").forEach((b) => {
      const s = b.dataset.sec, n = b.querySelector("span+span");
      b.classList.toggle("on", !view.q && s === view.sec);
      if (n && s in c) n.textContent = (c[s] || 0).toLocaleString();
      if (s === "Recent") b.classList.toggle("hidden", !c.Recent);
    });
  }
  function render(v) {
    if (st.status === "none") {
      v.innerHTML = `<div class="page"><h1>Live TV</h1><p class="muted">${S.link || S.init ? "No playlist yet. Add your M3U playlist link on the TV or the Control page, then tap Refresh from TV." : "Link your TV to use its Live TV playlist here."}</p>
        <div class="actions">${S.link ? `<button class="btn small" data-act="retry">Refresh from TV</button>` : `<a class="btn small" href="#/pair">Link your TV</a>`}</div></div>`;
      return;
    }
    if (st.status === "loading") {
      v.innerHTML = `<div class="page"><h1>Live TV</h1><div class="notice"><div class="spinner"></div><p class="muted">Loading your channels&#8230;</p></div></div>`;
      return;
    }
    if (st.status === "error") {
      // The browser can't read the provider, but VLC can: hand it the whole playlist (your own link from the TV).
      const m3u = String((S.init && S.init.m3u_url) || "").trim();
      const vlc = st.msg === LIVE_NO && navigator.onLine !== false && /^https?:\/\//i.test(m3u);
      const app = isMac ? "iina" : "vlc";
      v.innerHTML = `<div class="page"><h1>Live TV</h1><div class="panel"><h2>Live TV</h2><p>${vlc ? `Your provider blocks web browsers, so the channel list can't load here. ${EXT_NAME[app]} can open it: ${isMac ? "click" : "tap"} below, then pick a channel in its playlist${isMac ? " (the list button in IINA's player)" : ""}. A big list can take a minute to load the first time.${isMac ? ` Get IINA free at <a href="https://iina.io" target="_blank" rel="noopener">iina.io</a>.` : ""}` : esc(st.msg)}</p>
        <div class="rowf" style="margin-top:10px">${vlc ? `<a class="btn small primary" href="${esc(extUrl(app, m3u) + (app === "iina" ? "&mpv_user-agent=" + encodeURIComponent(LIVE_UA) : ""))}">Open channels in ${EXT_NAME[app]}</a><button class="btn small" data-act="copym3u">Copy playlist link</button>` : ""}<button class="btn small" data-act="liveretry">Try again</button></div>
        ${vlc && isMac ? `<p class="muted" style="margin-top:10px">If IINA still asks for a login, click Cancel and try VLC for Mac (free at <a href="https://www.videolan.org" target="_blank" rel="noopener">videolan.org</a>): click Copy playlist link, then in VLC choose File &gt; Open Network, paste the link and click Open.</p>` : ""}</div></div>`;
      return;
    }
    const c = counts();
    // What's on (rows) is the default for every profile; the Kids profile opens All Channels on Kids.
    if (view.sec && !["All", "Favorites", "Recent"].includes(view.sec) && !String(view.sec).startsWith("game:")) view.sec = "";
    if (isKids() && !view.kindSet) { view.kind = "kids"; view.azOpen = true; view.kindSet = true; }
    const stale = !RC.ready() && S.link && S.status === "offline";
    v.innerHTML = `<div class="page"><h1>Live TV</h1><p class="muted${st.note ? "" : " hidden"}" id="lvNote" role="status">${esc(st.note || "")}</p>
      ${stale ? `<div class="panel" id="lvStale" style="margin-bottom:12px"><h2>Connect this phone to your house</h2><p class="muted">So favorites and lists come from every TV, not just one: on any TV go to Settings &gt; Network &gt; Connect a phone, then type its code in this app's Settings &gt; House and devices.</p></div>` : ""}
      <div class="lv-wrap">
      <div class="chips" id="lvChips"><button class="chip" type="button" data-act="livesec" data-sec=""><span>What's on</span><span></span></button>${["Favorites", "Recent"].map((s) => `<button class="chip${s === "Favorites" || c[s] ? "" : " hidden"}" type="button" data-act="livesec" data-sec="${esc(s)}"><span>${s === "Favorites" ? "&#9733; " : ""}${esc(s)}</span><span>${(c[s] || 0).toLocaleString()}</span></button>`).join("")}${(() => { const ls = LEAGUES.filter((L) => inSeason(L) && HOME_LEAGUES.has(L.id)); return ls.length ? `<span class="lv-hd">Schedules</span>${ls.map((L) => `<button class="chip lv-game" type="button" data-act="livesec" data-sec="game:${L.id}"><span>${esc(L.label)}</span><span>${SCHED[L.id] ? SCHED[L.id].games.filter((x) => x.state !== "post").length : ""}</span></button>`).join("")}` : ""; })()}</div>
      <div><div class="lv-tools"><input id="lvQ" type="search" placeholder="Search channels" autocomplete="off" enterkeyhint="search" aria-label="Search channels" value="${esc(view.q)}"></div>
      <div id="lvGrid"></div><div class="more"><button class="btn hidden" id="lvMore" data-act="livemore">Show more</button></div></div></div></div>`;
    let t = 0;
    $("#lvQ", v).addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { view.q = e.target.value; view.shown = 0; drawGrid(); }, 200); });
    drawGrid();
    loadGameCounts();
  }
  async function show(v, tok) {
    pullFavs().catch(() => {});
    if (st.status === "idle" || st.status === "loading" || st.key !== String((S.init && S.init.m3u_url) || "").trim()) {
      if (!(S.init && S.init.m3u_url)) st = { status: "none", list: null, msg: "", key: "" };
      else {
        const url = String(S.init.m3u_url).trim();
        st = { ...st, status: "loading" }; render(v); // a new object, like every other change of st
        if (!loading || loading.url !== url) {
          const job = { url, p: null };
          job.p = load().finally(() => { if (loading === job) loading = null; });
          loading = job;
        }
        await loading.p;
        if (tok !== routeTok) return;
      }
    }
    render(v);
    if (st.status === "ok") { restorePick(); gxLoad(); }
  }

  // ---------- player ----------
  // Player apps get the provider's .ts link for a live channel when it allows .ts: IINA stopped at 1:20 and replayed
  // that part on the .m3u8 link, and played on with .ts (J's Mac, October 18, 2026). The browser player keeps .m3u8.
  let xtTs = false;
  const extLive = (u) => (xtTs && /\/live\/[^/]+\/[^/]+\/[^/]+\.m3u8(\?.*)?$/i.test(u) ? u.replace(/\.m3u8(\?.*)?$/i, ".ts$1") : u);
  let hlsPromise = null;
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsPromise) {
      hlsPromise = new Promise((resolve, reject) => {
        const sc = document.createElement("script");
        sc.src = HLS_JS; sc.async = true; sc.crossOrigin = "anonymous";
        sc.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error("hls")));
        sc.onerror = () => { hlsPromise = null; reject(new Error("hls")); };
        document.head.appendChild(sc);
      });
    }
    return hlsPromise;
  }
  const nativeHls = () => { try { return !!document.createElement("video").canPlayType("application/vnd.apple.mpegurl"); } catch { return false; } };
  // Apple's own player on iPhone, iPad and Safari. Elsewhere hls.js, even where the browser now plays HLS itself
  // (newer Chrome): hls.js gives the per-segment speed and bitrate the quality fallback measures.
  const appleHls = () => { const ua = navigator.userAgent; return /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) || (/Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Android|Edg/.test(ua)); };
  const playsHere = (c) => !st.ext && !mixedBlocked(c.url);
  /** The 1080p or HD copy of a 4K channel in the playlist (same guide key), or null. */
  const lowerChannel = (c) => { const j = QF.liveSibling(st.list, c, gkey, playsHere); return j >= 0 ? st.list[j] : null; };
  const tierName = (c) => ({ 4: "4K", 3: "1080p", 2: "HD", 1: "SD" }[QF.tierOf(c.raw || c.name)] || "HD");
  /** Xtream style .ts links usually have an HLS copy at the same address. "" when the browser can't play it. */
  const hlsUrl = (u) => {
    if (/\/live\/[^/]+\/[^/]+\/[^/]+\.ts(\?.*)?$/i.test(u)) u = u.replace(/\.ts(\?.*)?$/i, ".m3u8$1");
    return mixedBlocked(u) || /\.ts(\?.*)?$/i.test(u) ? "" : u;
  };
  /**
   * Before a 4K channel opens: time one of its segments (2.5 s at most) for the stream's real bitrate and this
   * connection's real speed. null when the provider doesn't let the browser read it (then the player measures).
   */
  async function probe(url) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 2500);
    const opt = { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" };
    try {
      const r = await fetch(url, opt);
      if (!r.ok) return null;
      const pl = QF.parsePlaylist(await r.text(), r.url || url);
      if (!pl || pl.master) return null; // several qualities: the player picks among them
      const t0 = performance.now();
      let bytes = 0, complete = false;
      try {
        const r2 = await fetch(pl.seg.url, opt);
        if (!r2.ok || !r2.body) return null;
        const rd = r2.body.getReader();
        for (;;) { const x = await rd.read(); if (x.done) { complete = true; break; } bytes += x.value.length; }
      } catch {} // cut off at 2.5 s: the speed so far still counts
      const res = QF.probeResult(bytes, performance.now() - t0, pl.seg.dur, complete);
      return res.est > 0 ? res : null;
    } catch { return null; } finally { clearTimeout(t); }
  }
  /** Quality Auto: which copy of a 4K channel to open (QF.startTier), from this device's memory and a probe. */
  async function upfront(ch, key) {
    const m = qmem(), c = m.ch[key] || {}, now = Date.now();
    let est = m.est, estAt = m.estAt, br = c.br || 0;
    if (!(est > 0 && now - estAt <= QF.T.freshMs)) {
      const u = hlsUrl(ch.url), pr = u ? await probe(u) : null;
      if (pr) { est = pr.est; estAt = Date.now(); noteSpeed(est, true); if (pr.br) { br = pr.br; noteChannel(key, { br }); } }
    }
    const pick = QF.startTier({ now: Date.now(), est, estAt, br, down: c.down || 0 });
    if (pick.clear) noteChannel(key, { down: 0 });
    return Object.assign(pick, { est: est > 0 && Date.now() - estAt <= QF.T.freshMs ? est : 0, br });
  }
  const UPFRONT = { froze_before: "Playing 1080p. This channel froze in 4K here before.", slow_network: "Playing 1080p. Your connection is slower than this 4K stream." };
  const feedName = (c) => String(c.raw || c.name).replace(/^\s*[|[(]?\s*(?:US|USA)\s*[|:\])]\s*/i, "").trim();
  let handed = { url: "", at: 0 }; // the last channel given to the player app
  // Channel up and down: the channels of the list the player was opened from, and where it is in that list. Quick
  // presses only change the name shown; the stream opens once they stop (the TV's player does the same).
  let seq = { list: [], at: 0, timer: 0 };
  function flip(d) {
    const n = seq.list.length, box = $("#lvPlayer"); if (!box || n < 2) return;
    seq.at = (seq.at + d + n) % n;
    const i = seq.list[seq.at], ch = st.list && st.list[i]; if (!ch) return;
    $(".pl-title b", box).textContent = ch.name;
    seq.now = i; paintNow(); paintStar(); want(ch.sid);
    clearTimeout(seq.timer);
    seq.timer = setTimeout(() => { if ($("#lvPlayer")) play(i, feedsOf(i)); }, 450);
  }
  /** Every feed of channel [i]'s network, best first; null when it stands alone or is a family of different stations. */
  const feedsOf = (i) => { const g = st.idx && st.idx.list.find((x) => !x.family && x.feeds.length > 1 && x.feeds.includes(i)); return g ? g.feeds : null; };
  /** The player's second line: what is on this channel now. */
  function paintNow() {
    const e = $("#lvNowT"); if (!e || !st.list || !st.list[seq.now]) return;
    const p = nowOn(seq.now) || fallback(st.list[seq.now], Date.now());
    e.textContent = p && p.title ? p.title + (p.end && !p.untimed ? " \u00b7 until " + clock(p.end) : "") : "";
  }
  function paintStar() {
    const b = $("#lvFavB"), ch = st.list && st.list[seq.now]; if (!b || !ch) return;
    const on = favs().has(favKey(ch.url));
    b.textContent = on ? "\u2605" : "\u2606"; b.classList.toggle("on", on); b.setAttribute("aria-label", on ? "Remove from favorites" : "Add to favorites");
  }
  document.addEventListener("keydown", (e) => {
    if (!$("#lvPlayer") || e.altKey || e.ctrlKey || e.metaKey || (e.target && e.target.tagName === "SELECT")) return;
    const d = { ArrowUp: -1, PageUp: -1, ChannelUp: -1, ArrowDown: 1, PageDown: 1, ChannelDown: 1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); flip(d); } else if (e.key === "Escape") { e.preventDefault(); closePlayer(); }
  }, true);
  // The phone's Back (or a swipe) closes the player and stays on the page: opening it adds one step to the history.
  let leaving = false; // closePlayer took that step back itself: its event must not close a player opened since
  window.addEventListener("popstate", () => {
    if (leaving) { leaving = false; if ($("#lvPlayer")) history.pushState({ lv: 1 }, ""); return; }
    if ($("#lvPlayer")) closePlayer();
  });
  // ---------- the feeds of one game or network, on an iPhone ----------
  // Jarvis can't see what Apple's player shows, and that player has no picture for HEVC in a live channel: the sound and
  // the clock run on black (tools/iphone, December 25, 2026). So the feeds stay listed under it: X, then the next one.
  const PICK_KEY = "mcdtv_here_feeds"; // iPhone often loads Jarvis again after X: the open list is put back
  const PICK_MS = 4 * 3600000;
  let pick = null; // {title, keys, tried, pid, at}, replaced whole; null = closed
  /** Feeds marked "No picture" on this phone: stream numbers. They open in the player app. */
  const DARK_KEY = "mcdtv_web_here_dark";
  const darks = () => { try { const a = JSON.parse(LS.get(DARK_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
  const isDark = (i) => darks().includes(favKey(st.list[i].url));
  const canHere = (i) => { const c = st.list && st.list[i]; return !!c && (st.ext || mixedBlocked(c.url)) && !!hereUrl(c.url); };
  /** HEVC by its name, small raised letters (\u2074\u1d37) included. */
  const looksHevc = (i) => /HEVC|H\.?265|X265|4K|UHD|2160P|3840P|8K/i.test(String(st.list[i].raw || st.list[i].name).normalize("NFKC").replace(/\u2c7d/g, "V"));
  /** Feeds that are usually HEVC go after the others, and feeds marked "No picture" last. */
  const hereOrder = (feeds) => { const d = new Set(darks()), w = (i) => (d.has(favKey(st.list[i].url)) ? 2 : looksHevc(i) ? 1 : 0); return feeds.slice().sort((a, b) => w(a) - w(b)); };
  function setPick(next) {
    pick = next;
    try { if (pick) sessionStorage.setItem(PICK_KEY, JSON.stringify(pick)); else sessionStorage.removeItem(PICK_KEY); } catch {}
    paintPick();
  }
  function openPick(title, feeds, playing) {
    const keys = [...new Set(hereOrder(feeds).slice(0, 60).map((i) => favKey(st.list[i].url)))].filter((k) => k[0] === "#"); // stream numbers only, never a link
    const same = pick && pick.title === title && pick.keys.slice().sort().join() === keys.slice().sort().join();
    const tried = same ? pick.tried : [], k = playing == null ? "" : favKey(st.list[playing].url);
    setPick({ title, keys, tried: k && !tried.includes(k) ? [...tried, k] : tried, pid: S.profile || "p1", at: Date.now() });
  }
  function paintPick() {
    const old = $("#lvPick"), top = old ? $(".lv-pl", old).scrollTop : 0; if (old) old.remove();
    const ix = pick && st.status === "ok" ? byKeys(pick.keys) : []; if (!ix.length) return;
    const box = document.createElement("div"); box.id = "lvPick"; box.className = "lv-pick";
    box.innerHTML = `<div class="lv-ps" role="dialog" aria-modal="true" aria-label="${esc(pick.title)}"><div class="lv-pt"><b>${esc(pick.title)}</b><button class="btn small" type="button" data-act="lvpickx">Close</button></div>
      <p class="muted">${pick.tried.length ? "Sound but no picture? This iPhone can't show that feed. Tap No picture, and Jarvis will use VLC for it." : "Play here stays in Jarvis. VLC plays every kind of feed."}</p>
      <div class="lv-pl">${ix.map((i) => { const dark = isDark(i), tried = pick.tried.includes(favKey(st.list[i].url));
        return `<div class="lv-pf"><span><b>${esc(feedName(st.list[i]))}</b>${dark ? "<small>No picture here</small>" : tried ? "<small>Tried here</small>" : ""}</span>
        ${dark || tried ? `<button class="btn small" type="button" data-act="lvpickdark" data-idx="${i}">${dark ? "Undo" : "No picture"}</button>` : ""}${dark ? "" : `<button class="btn small${tried ? "" : " primary"}" type="button" data-act="lvpickhere" data-idx="${i}">${tried ? "Again" : "Play here"}</button>`}<button class="btn small${dark ? " primary" : ""}" type="button" data-act="lvpickapp" data-idx="${i}">VLC</button></div>`; }).join("")}</div></div>`;
    box.addEventListener("click", (e) => { if (e.target === box) setPick(null); });
    document.body.appendChild(box); $(".lv-pl", box).scrollTop = top;
  }
  /** After X, when the page was loaded again: the list that was open. */
  function restorePick() {
    if (pick || !isPhoneApple) return;
    let o = null; try { o = JSON.parse(sessionStorage.getItem(PICK_KEY) || "null"); } catch {}
    if (o && Array.isArray(o.keys) && Array.isArray(o.tried) && o.pid === (S.profile || "p1") && Date.now() - o.at < PICK_MS) setPick(o); else if (o) setPick(null);
  }
  window.addEventListener("hashchange", () => { if (pick) setPick(null); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pick) setPick(null); });
  /** A card (a game, a recent channel): on an iPhone it asks where to play, unless Settings says inside Jarvis. */
  function openCard(list, title, feeds) {
    if (!canHere(feeds[0]) || favKey(st.list[feeds[0]].url)[0] !== "#") { openFrom(list, feeds[0], feeds); return; }
    const best = hereOrder(feeds)[0];
    if (hereOn()) play(best, feeds, null, !isDark(best), title); else openPick(title, feeds);
  }

  const OFF_AIR = "This channel isn't playing right now. It may be off the air. Try again, or pick another channel.";
  let everPlayed = false; // a channel played in this browser: later failures are the channel's, not the browser's
  /**
   * Plays channel [i]. [tried]: feeds of this network that did not open just now (skipped). [feeds]: every feed of its network (best first), listed in the player to switch to.
   * An open player changes channel and keeps its video element, which the first tap unlocked on iPhone.
   * [here]: true = Apple's player, false = the player app, not set = what Settings says.
   */
  async function play(i, feeds, tried, here, title) {
    const picked = st.list && st.list[i]; if (!picked) return;
    feeds = Array.isArray(feeds) && feeds.length > 1 && feeds.includes(i) ? feeds.slice(0, 80) : null;
    let ch = picked;
    noteRecent(ch); paintChips();
    // The browser can't play this channel (provider blocks browsers, or an http stream on this https page):
    // hand it to the player app, named the way the provider accepted for the channel list.
    if (st.ext || mixedBlocked(ch.url)) {
      if (handed.url === ch.url && Date.now() - handed.at < 2000) return; // a double tap opens the player app once
      handed = { url: ch.url, at: Date.now() };
      const url = here || (here !== false && hereOn() && !isDark(i)) ? hereUrl(ch.url) : "";
      if (url) { closePlayer(); openPick(title || ch.name, feeds || feedsOf(i) || [i], i); location.href = url; return; } // Apple's player, on top of this page
      // Live channels always go to VLC on a phone (the provider accepts VLC); movies and shows go to Infuse.
      const app = isMac ? "iina" : "vlc";
      const link = extUrl(app, extLive(ch.url)) + (app === "iina" ? "&mpv_user-agent=" + encodeURIComponent(st.ua || LIVE_UA) : "");
      toast("Opening " + ch.name + " in " + EXT_NAME[app] + "…", "ok");
      location.href = link;
      return;
    }
    let box = $("#lvPlayer");
    if (box) stopPlayer();
    else {
      box = document.createElement("div");
      box.className = "lv-player"; box.id = "lvPlayer";
      box.innerHTML = `<div class="pl-top"></div><div class="pl-stage"><video id="lvVid" controls playsinline webkit-playsinline autoplay></video></div>
        <div class="lv-flip${seq.list.length > 1 ? "" : " hidden"}"><button class="btn small" type="button" id="lvPrev" aria-label="Previous channel">&#9650; Channel</button><button class="btn small" type="button" id="lvNext" aria-label="Next channel">&#9660; Channel</button></div>`;
      document.body.appendChild(box);
      document.body.style.overflow = "hidden";
      $("#lvPrev", box).addEventListener("click", () => flip(-1));
      $("#lvNext", box).addEventListener("click", () => flip(1));
      if (!leaving && !(history.state && history.state.lv)) history.pushState({ lv: 1 }, "");
    }
    $(".pl-top", box).innerHTML = `<button class="pl-back" type="button" id="lvBack">&#8249; Back</button>
      <div class="pl-title"><b>${esc(ch.name)}</b><span id="lvNowT"></span><span class="muted" id="lvLine">Live TV</span>${feeds ? `<select class="pl-feed" id="lvFeed" aria-label="Feed">${feeds.map((j) => `<option value="${j}"${j === i ? " selected" : ""}>${esc(feedName(st.list[j]))}</option>`).join("")}</select>` : ""}</div>
      <button class="lv-star" type="button" id="lvFavB"></button>`;
    $$(".pl-tap, .pl-msg, .lv-wait", box).forEach((e) => e.remove());
    $(".pl-stage", box).insertAdjacentHTML("beforeend", `<button class="pl-tap hidden" id="lvTap" type="button" aria-label="Play"><i aria-hidden="true">&#9654;</i>Tap to play</button>
      <div class="pl-msg hidden" id="lvMsg"><p id="lvMsgText"></p><div class="rowf" style="justify-content:center"><button class="btn small primary" type="button" id="lvAgain">Try again</button><button class="btn small" type="button" id="lvClose">Back to channels</button></div></div>
      <div class="lv-wait hidden" id="lvWait" role="status">Reconnecting&#8230;</div>`);
    seq.now = i; paintNow(); paintStar(); want(ch.sid);
    $("#lvFavB", box).addEventListener("click", () => { toggleFav(seq.now); paintStar(); });
    const vid = $("#lvVid", box), msg = $("#lvMsg", box), tapBtn = $("#lvTap", box);
    let hls = null, done = false, timer = 0, started = false;
    const ac = new AbortController(), on = (ev, f) => vid.addEventListener(ev, f, { signal: ac.signal }); // gone when this channel closes
    const waitBox = $("#lvWait", box);
    const fail = (text) => {
      if (done) return;
      // Never opened: the network's next feed, before giving up (three at most).
      const next = !started && feeds && (tried || []).length < 3 && feeds.find((j) => j !== i && !(tried || []).includes(j));
      if (next != null && next !== false) { play(next, feeds, [...(tried || []), i]); playerNote($("#lvVid"), "That feed isn't answering. Trying another."); return; }
      done = true; clearTimeout(timer); clearTimeout(again.t); tapBtn.classList.add("hidden"); waitBox.classList.add("hidden");
      try { if (hls) hls.destroy(); } catch {} hls = null;
      try { vid.pause(); vid.removeAttribute("src"); vid.load(); } catch {}
      $("#lvMsgText", box).textContent = navigator.onLine === false ? "No internet connection." : text || LIVE_NO; msg.classList.remove("hidden");
    };
    PLAYER.stop = () => { done = true; ac.abort(); clearTimeout(timer); clearTimeout(swTimer); clearTimeout(again.t); try { if (hls) hls.destroy(); } catch {} try { vid.pause(); vid.removeAttribute("src"); vid.load(); } catch {} };
    $("#lvBack", box).addEventListener("click", () => closePlayer());
    $("#lvClose", box).addEventListener("click", () => closePlayer());
    $("#lvAgain", box).addEventListener("click", () => play(i, feeds));
    const feedSel = $("#lvFeed", box);
    if (feedSel) feedSel.addEventListener("change", () => play(+feedSel.value, feeds));
    // A channel that was playing and broke (weak Wi-Fi, a provider hiccup) is opened again by itself: after 1, 2, 4,
    // then every 8 seconds, about two minutes in all, and at once when the connection comes back.
    const again = { n: 0, t: 0, at: 0 };
    function reopen() {
      if (done) return;
      clearTimeout(again.t); clearTimeout(swTimer);
      if (again.n >= 16) { fail(OFF_AIR); return; }
      waitBox.classList.remove("hidden");
      again.t = setTimeout(() => { again.at = Date.now(); attach(hlsUrl(ch.url)); }, Math.min(8000, 1000 * 2 ** again.n++));
    }
    window.addEventListener("online", () => { if (!waitBox.classList.contains("hidden")) { again.n = 0; reopen(); } else if (done && !msg.classList.contains("hidden")) play(i, feeds); }, { signal: ac.signal });
    let swTimer = 0; // the switch limit (armSwitch, below)
    on("playing", () => { started = everPlayed = true; again.n = 0; waitBox.classList.add("hidden"); clearTimeout(timer); clearTimeout(swTimer); tapBtn.classList.add("hidden"); });
    // The 25 s stall timer runs only while the video is really trying to play, not while it waits for a tap.
    // On time-out: back to the copy that was playing when this was a switch, else the failure message.
    // (failOrBack is defined below, before any timer can fire.)
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (!started && vid.readyState < 2) failOrBack(LIVE_NO); }, 25000); };
    // A switch (step down, or back to the copy that played) gets its own 25 s limit, without touching `started`
    // (the quality watch keeps running). Before, a lower copy that never loaded and never failed (native HLS on
    // iPhone) left the player spinning for good (STATE-MACHINES.md, "Web Live TV player").
    const armSwitch = () => { clearTimeout(swTimer); swTimer = setTimeout(() => { if (!done && vid.readyState < 2) failOrBack(LIVE_NO); }, 25000); };
    // iPhone blocks autoplay until a tap: show the big Play button and hold the timer until it is tapped.
    const needTap = () => { if (done || started) return; clearTimeout(timer); tapBtn.classList.remove("hidden"); };
    tapBtn.addEventListener("click", () => { tapBtn.classList.add("hidden"); arm(); start(); });
    // Started another way (the video's own controls): the timer starts now too.
    on("play", () => { if (!tapBtn.classList.contains("hidden")) { tapBtn.classList.add("hidden"); arm(); } });
    function start() {
      if (done) return;
      let p;
      try { p = vid.play(); } catch (e) { p = Promise.reject(e); }
      if (p && p.then) p.then(() => tapBtn.classList.add("hidden"), (e) => { if (e && e.name === "NotAllowedError") needTap(); });
      // Older browsers return nothing: if it is still paused a moment later, ask for a tap.
      else setTimeout(() => { if (vid.paused && !started && !vid.error) needTap(); }, 1500);
    }

    // ---- quality ----
    // A 4K channel can open as its 1080p copy: Max 1080p always, Auto when startTier says so (it froze here
    // before, or the probe measured a connection slower than the stream). Then the player watches it (QF.monitor)
    // and steps down once if it struggles. It never steps back up, so quality can't flip back and forth.
    const key = gkey(picked.raw || picked.name), mode = qualityMode();
    const lower = QF.tierOf(picked.raw || picked.name) === 4 ? lowerChannel(picked) : null;
    let note = "";
    if (lower && mode === "1080") {
      ch = lower; note = "Playing 1080p. Quality is set to Max 1080p.";
      qlog({ w: "live", name: picked.name, from: "4K", to: tierName(lower), why: "", note: "Max 1080p" });
    } else if (lower && mode === "auto") {
      // The probe takes up to 2.5 s: let this tap unlock the video now, so iPhone plays it without a second tap.
      try { const p0 = vid.play(); if (p0 && p0.catch) p0.catch(() => {}); } catch {}
      const pick = await upfront(picked, key);
      if (done) return;
      if (pick.tier === "1080") { ch = lower; note = UPFRONT[pick.why] || STEPPED; }
      if (pick.why) qlog({ w: "live", name: picked.name, from: "4K", to: pick.tier === "1080" ? tierName(lower) : "4K", why: pick.why, est: pick.est, br: pick.br });
    }
    if (ch !== picked) $("#lvLine", box).textContent = "Live TV · " + tierName(ch);
    arm();
    const url = hlsUrl(ch.url);
    if (!url) { fail(LIVE_NO); return; }
    const mon = QF.monitor(Date.now()), bw = QF.estimator();
    let segBr = [], stepped = ch !== picked, locked = false, prevUrl = ch !== picked ? hlsUrl(picked.url) || "" : "", lastH = 0;
    const brNow = () => (segBr.length ? segBr.reduce((a, b) => a + b, 0) / segBr.length : 0) || ((hls && hls.levels && hls.levels[hls.currentLevel]) || {}).bitrate || 0;
    on("waiting", () => { if (started && !vid.paused && !vid.seeking) mon.stall(Date.now()); });
    on("playing", () => mon.resume(Date.now()));
    on("seeking", () => mon.cancel());
    /** Step down once: cap a multi-quality stream at 1080p, else open the playlist's 1080p or HD copy here. */
    function stepDown(why) {
      stepped = true;
      const est = bw.estimate(), br = brNow();
      const cap = hls ? QF.capLevel(hls.levels) : -1;
      if (cap >= 0) {
        locked = true; hls.autoLevelCapping = cap; if (hls.currentLevel > cap) hls.nextLevel = cap;
        noteChannel(key, { down: Date.now(), br });
        qlog({ w: "live", name: picked.name, from: "4K", to: (hls.levels[cap].height || 1080) + "p", why, est, br });
        playerNote(vid, STEPPED);
        return;
      }
      const lo = lowerChannel(picked), u = lo && hlsUrl(lo.url);
      if (!u) { qlog({ w: "live", name: picked.name, from: "4K", to: "4K", why, est, br, note: "no 1080p copy in the playlist" }); return; }
      noteChannel(key, { down: Date.now(), br });
      qlog({ w: "live", name: picked.name, from: "4K", to: tierName(lo), why, est, br });
      prevUrl = hlsUrl(ch.url); ch = lo;
      $("#lvLine", box).textContent = "Live TV · " + tierName(lo);
      attach(u);
      playerNote(vid, STEPPED);
    }
    function watch() {
      if (stepped || mode !== "auto") return;
      const h = vid.videoHeight || ((hls && hls.levels && hls.levels[hls.currentLevel]) || {}).height || 0;
      if (!QF.is4k(ch.raw || ch.name, h)) return;
      const why = mon.check(Date.now());
      if (why) stepDown(why);
    }
    // Stalls are checked every second (a long one has no other event); speed after each downloaded segment.
    const qTimer = setInterval(() => { if (done || !document.body.contains(vid)) { clearInterval(qTimer); return; } paintNow(); if (started) { watch(); frozen(); } }, 1000);
    /** No fatal error, but the picture stands still: say so after 8 s, open the stream again after 20 s. */
    function frozen() {
      if (vid.paused && !vid.error || vid.currentTime !== lastT) { lastT = vid.currentTime; moved = Date.now(); if (!vid.paused && !again.n) waitBox.classList.add("hidden"); return; }
      const ms = Date.now() - moved;
      if (ms > 8000) waitBox.classList.remove("hidden");
      if (ms > 20000) { moved = Date.now(); reopen(); }
    }
    /** If the lower copy won't play, go back to the channel that was playing. */
    const failOrBack = (text) => {
      if (done) return;
      if (!prevUrl) { if (started) reopen(); else fail(everPlayed ? OFF_AIR : text); return; }
      const u = prevUrl; prevUrl = ""; attach(u);
    };
    let Hls = null, native = false;
    let attached = 0, moved = Date.now(), lastT = 0;
    async function attach(u) {
      if (done) return;
      if (attached++ > 0) armSwitch();
      moved = Date.now();
      try { if (hls) hls.destroy(); } catch {}
      hls = null; segBr = []; lastH = 0; native = false;
      mon.restart(Date.now());
      const useNative = () => { native = true; vid.src = u; start(); };
      if (nativeHls() && appleHls()) { useNative(); return; }
      if (!Hls) {
        try { Hls = await loadHls(); } catch { if (nativeHls()) useNative(); else fail("The video player could not load. Check your internet connection."); return; }
        if (done) return;
      }
      if (!Hls.isSupported()) { if (nativeHls()) useNative(); else fail(LIVE_NO); return; }
      // Start from the last speed measured here, and move up only with a wide margin (hysteresis). The buffer
      // stays at hls.js's normal size: for live sports Jarvis drops resolution, it never adds delay.
      const m = qmem(), fresh = m.est > 0 && Date.now() - m.estAt <= QF.T.freshMs;
      const h = hls = new Hls({ debug: false, enableWorker: true, lowLatencyMode: false, abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,
        ...(fresh ? { abrEwmaDefaultEstimate: m.est } : {}) });
      let mended = false;
      h.on(Hls.Events.ERROR, (_e, d) => {
        if (!d || !d.fatal || h !== hls) return;
        if (d.type === "mediaError" && started && !mended) { mended = true; h.recoverMediaError(); return; } // a bad piece of video: the decoder starts again
        failOrBack(d.response && d.response.code >= 400 ? OFF_AIR : LIVE_NO); // the provider answered: the browser is not the problem
      });
      h.on(Hls.Events.MANIFEST_PARSED, () => {
        if (mode === "1080") { const cap = QF.capLevel(h.levels); if (cap >= 0) h.autoLevelCapping = cap; }
        start();
      });
      h.on(Hls.Events.FRAG_LOADED, (_e, d) => {
        const f = d && d.frag, s = f && f.stats;
        if (!f || f.sn === "initSegment" || !s || !(s.loaded > 0)) return;
        const ms = s.loading.end - s.loading.start;
        bw.add(s.loaded, ms);
        if (f.duration > 0) { segBr.push(8 * s.loaded / f.duration); if (segBr.length > 4) segBr.shift(); }
        noteSpeed(bw.estimate());
        // The struggle check takes this segment's own speed: the in-a-row counts are the smoothing, and the
        // average (still full of earlier fast downloads) reacted 15 s late in the throttled test.
        mon.sample(Date.now(), 8000 * s.loaded / Math.max(ms, QF.T.minDelayMs), brNow());
        if (started) watch();
      });
      // Every rendition switch is logged. hls.js leaving a 4K level for a lower one locks the cap there.
      h.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => {
        const lv = h.levels[d.level]; if (!lv) return;
        const was = lastH; lastH = lv.height || 0;
        if (!was || was === lastH) return;
        qlog({ w: "live", name: picked.name, from: was + "p", to: lastH + "p", why: "", est: bw.estimate(), br: lv.bitrate, note: "player switch" });
        if (was >= 1600 && lastH < 1600 && !locked) { locked = stepped = true; const cap = QF.capLevel(h.levels); if (cap >= 0) h.autoLevelCapping = cap; noteChannel(key, { down: Date.now(), br: brNow() }); playerNote(vid, STEPPED); }
      });
      h.loadSource(u);
      h.attachMedia(vid);
    }
    on("error", () => { if (native) failOrBack(LIVE_NO); });
    if (note) playerNote(vid, note);
    attach(url);
  }
  const PLAYER = { stop: null };
  function stopPlayer() { if (PLAYER.stop) { const s = PLAYER.stop; PLAYER.stop = null; try { s(); } catch {} } }
  function closePlayer() {
    const b = $("#lvPlayer");
    stopPlayer(); clearTimeout(seq.timer);
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
    if (b) { b.remove(); homeSoon(); if (!leaving && history.state && history.state.lv) { leaving = true; history.back(); } } // Recently watched has a new first tile
    document.body.style.overflow = "";
  }
  async function until(f, ms) { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 100)); }
  function openFrom(list, i, feeds) {
    let l = [...new Set(list)];
    if (l.length < 2 || !l.includes(i)) { // one search result: up and down go through every network
      const own = feedsOf(i) || [i]; l = st.idx.list.map((g) => (g.feeds.some((j) => own.includes(j)) ? i : g.feeds[0])); l = [...new Set(l)];
    }
    seq = { list: l.includes(i) ? l : [i], at: Math.max(0, l.indexOf(i)), timer: 0, now: i };
    play(i, feeds);
  }
  /** The channel list is loaded (Home asks for it without opening Live TV). False when it can't load. */
  async function ready() {
    const url = String((S.init && S.init.m3u_url) || "").trim(); if (!url) return false;
    if (st.status !== "ok" || st.key !== url) {
      if (!loading || loading.url !== url) { const job = { url, p: null }; job.p = load().finally(() => { if (loading === job) loading = null; }); loading = job; }
      await loading.p;
    }
    return st.status === "ok";
  }
  function reset() { st = { status: "idle", list: null, msg: "", key: "" }; view = { sec: "", q: "", shown: 0 }; loading = null; }
  return {
    show, closePlayer, xtreamOf, gkey,
    reset,
    redraw,
    section(sec) { view.sec = sec; view.q = ""; view.shown = 0; const q = $("#lvQ"); if (q) q.value = ""; drawGrid(); },
    fav: toggleFav,
    game(id) { view.game = view.game === id ? "" : id; drawGrid(true); },
    more() { view.shown += PAGE; drawGrid(); },
    /** "Play here" on a channel row. */
    here(i) { // a feed that is likely black here, with others to pick from: show them first
      const own = feedsOf(i), best = own ? hereOrder(own)[0] : i;
      if (best !== i && (isDark(i) || looksHevc(i))) openPick(st.list[i].name, own); else play(i, null, null, true);
    },
    /** "No picture" on a feed, or Undo. */
    pickDark(i) {
      const k = favKey(st.list[i].url), d = darks(), was = d.includes(k);
      LS.set(DARK_KEY, JSON.stringify(was ? d.filter((x) => x !== k) : [k, ...d].slice(0, 500)));
      if (pick) openPick(pick.title, byKeys(pick.keys), null);
    },
    /** The feed list on an iPhone: play one here, open one in the player app, or close it. */
    pickHere(i) { if (pick) play(i, byKeys(pick.keys), null, true, pick.title); },
    pickApp(i) { play(i, null, null, false); },
    pickClose() { setPick(null); },
    /** A Recently watched card. */
    recent(i) { const p = nowOn(i); if (canHere(i)) openCard([], p ? p.title : st.list[i].name, feedsOf(i) ? [i, ...feedsOf(i).filter((j) => j !== i)] : [i]); else LV.playIn(i, ""); },
    /** A row tile: its first feed, with the rest in the player. Channel up and down go through the row. */
    tile(r, n) {
      const row = st.home && st.home.rows.find((x) => x.id === r), t = row && row.tiles[n]; if (!t || !t.feeds.length) return;
      const l = row.tiles.filter((x) => x.feeds.length).map((x) => x.feeds[0]);
      openCard(l, t.title, t.feeds);
    },
    /** A channel from a list; [gid] is its network in A-Z, so the player lists the other feeds. */
    playIn(i, gid) {
      const g = gid && st.gix && st.gix.get(gid), home = !view.q && !view.sec;
      const az = home && (view.kind && view.kind !== "all" ? st.idx.list.filter((x) => x.kind === view.kind) : st.idx.list).map((x) => (x === g ? i : x.feeds[0]));
      const l = home ? (az.includes(i) ? az : byKeys(recents())) : filtered();
      openFrom(l, i, g ? g.feeds : null);
    },
    feeds(gid) { view.open = view.open === gid ? "" : gid; drawHome(true); },
    kind(k) { view.kind = k; view.azShown = 0; view.open = ""; drawHome(true); },
    azMore() { view.azShown += PAGE; drawHome(true); },
    /**
     * Home's game banner, the same rule as the TV (data/HomeBanner.kt): a favorite team's game that is live or starts
     * within half an hour, and that a channel in the playlist carries. null when there is none.
     */
    async gameNow() {
      if (isKids() || !(S.init && S.init.m3u_url)) return null;
      const mine = teams(), of = (g, t) => LH.isMine(t, g.L.id, g.away.name, g.home.name);
      const ls = LEAGUES.filter((x) => HOME_LEAGUES.has(x.id) && inSeason(x) && mine.some((t) => t.league === x.id));
      const got = await Promise.all(ls.map((x) => loadLeague(x, true).catch(() => null)));
      const now = Date.now();
      const games = got.flatMap((x) => (x ? x.games : [])).filter((g) => (g.state === "in" || (g.state === "pre" && !g.tbd && g.start - now >= 0 && g.start - now <= 30 * 60000)) && mine.some((t) => of(g, t)))
        .sort((a, b) => (b.state === "in") - (a.state === "in") || a.start - b.start);
      if (!games.length || !(await ready())) return null;
      for (const g of games) {
        const ch = channelsFor(g); if (!ch.length) continue;
        const homeMine = mine.some((t) => t.league === g.L.id && LH.isMine(t, g.L.id, g.home.name, g.home.name));
        const live = g.state === "in", min = Math.floor((g.start - now) / 60000);
        return { id: g.id, league: g.L.id, live, mine: homeMine ? g.home : g.away, other: homeMine ? g.away : g.home, cast: g.casts[0] || "", channel: st.list[ch[0].i].name,
          status: live ? g.detail || "Live" : min <= 0 ? "Starting now" : `Starts in ${min} min` };
      }
      return null;
    },
    /** A tap on that banner: its best channel, with the others in the player. */
    playGame(id) {
      const g = Object.values(SCHED).flatMap((x) => x.games || []).find((x) => x.id === id), ch = g && st.status === "ok" ? channelsFor(g).map((x) => x.i) : [];
      if (ch.length) openCard(ch, g.away.name + " at " + g.home.name, ch);
    },
    /** Home's Live TV row: favorite channels and what is on, in favorites order. [] when the list can't load. */
    async favNow() {
      if (!(await ready())) return [];
      const ix = byKeys(lists().live.map(favKey)).slice(0, 20);
      ix.forEach((i) => want(st.list[i].sid));
      await until(() => ix.every((i) => !st.list[i].sid || EPG.get(st.list[i].sid)), 2500);
      return ix.map((i) => { const p = nowOn(i); return { key: favKey(st.list[i].url), name: st.list[i].name, show: p ? p.title : "" }; });
    },
    /** A tap in that row: channel up and down go through the favorites. */
    playFav(k) { const ix = byKeys(lists().live.map(favKey)), i = keyIdx().get(k); if (i == null) return; if (canHere(i)) LV.recent(i); else openFrom(ix, i, null); },
    /** For tests: the rows as built now. */
    homeNow() { return st.idx ? buildHome() : null; },
    /** Settings > Playback > Live TV guide changed. */
    guideExtra(on) { if (on) gxLoad(); else gxClear(); },
  };
})();
