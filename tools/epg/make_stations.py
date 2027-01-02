#!/usr/bin/env python3
"""Builds app/src/main/res/raw/tv_stations.txt: which tvpassport.com page has the listings of a channel (GuideWeb).

  curl -o ch.xml https://raw.githubusercontent.com/iptv-org/epg/master/sites/tvpassport.com/tvpassport.com.channels.xml
  python3 tools/epg/make_stations.py ch.xml [--check]

Lines: "page|NAME|NAME" for a network (the names it has in a playlist, from the catalog in LiveHome.kt), "page|#WABC" for
a local station by call sign. The index is iptv-org's (public domain). --check reads each network's page once.
"""
import collections, concurrent.futures, html, pathlib, re, sys, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "app/src/main/java/com/mcd/tv/data"
OUT = ROOT / "app/src/main/res/raw/tv_stations.txt"
chans = [(html.unescape(n), i) for i, n in re.findall(r'site_id="([^"]+)"[^>]*>([^<]+)<', open(sys.argv[1], encoding="utf-8").read())]
by_id = {i.split("/")[1]: i for _, i in chans}
catalog = [l.split("|") for l in re.search(r'CATALOG = """\n(.*?)\n"""', (DATA / "LiveHome.kt").read_text(), re.S).group(1).split("\n")]

CALL = re.compile(r"\(([KWC][A-Z]{2,3})(?:-[A-Z0-9]+)*\)|[KW]\d\d[A-Z]{2}|\([KW][A-Z]{2,3}\d")
WORDS = re.compile(r"\b(hd|us|usa|eastern|east|coast|feed|national|network|channel|tv|television|the|digital)\b|[^a-z0-9+&!]+", re.I)
ELSEWHERE = re.compile(r"west|pac|canad|mexic|latin|asia|africa|europe|australia|\buk\b|carib|brazil|spanish|philipp|israel|arab|india|intern|middle|mountain|hawaii|alaska|\bSD\b|toronto|demand", re.I)
norm = lambda s: WORDS.sub("", re.sub(r"\([^)]*\)", " ", s).lower()).replace("&", "and")
named = collections.defaultdict(list)
for n, i in chans:
    if not CALL.search(n) and not ELSEWHERE.search(n):
        named[norm(n)].append((n, i))

# The index names these differently, or has a namesake.
FIXED = {
    "fx": 6111, "showtime": 665, "own": 8587, "ifc": 6215, "sundance": 8264, "oxygen": 6846, "nbcspp": 10978, "fxm": 8463, "gaf": 11450,
    "heroesicons": 33483, "hsn": 7237, "reelz": 8836, "tbn": 8467, "sonymovie": 33741, "bbcnews": 10294, "rtnews": 17053, "bein": 10854, "wfn": 6307,
    "weather": 0, "mgmplus": 7610, "qvc": 6115, "tvone": 7082, "discovery": 649, "gametv": 0, "amcplus": 35317, "premierleague": 0, "cw": 20359, "cbs": 33725, "ginx": 0,
}
# Channels that have no line in the catalog: extra movie channels and regional sports.
MORE = {
    6313: ["HBO 2", "HBO2", "HBO HITS"], 7105: ["HBO COMEDY"], 7099: ["HBO SIGNATURE", "HBO DRAMA"], 7102: ["HBO ZONE", "HBO MOVIES"],
    7093: ["5 STARMAX", "5STARMAX", "CINEMAX CLASSICS"], 7097: ["MOREMAX", "CINEMAX HITS"], 7094: ["ACTION MAX", "ACTIONMAX", "CINEMAX ACTION"], 7100: ["THRILLERMAX"],
    7111: ["SHOWTIME 2", "SHO 2"], 7106: ["SHOWTIME SHOWCASE"], 7112: ["SHOWTIME WOMEN"], 7107: ["SHOWTIME EXTREME"], 7108: ["SHOWTIME FAMILY ZONE", "SHOWTIME FAMILY"], 7109: ["SHOWTIME NEXT"],
    7087: ["STARZ CINEMA"], 7088: ["STARZ COMEDY"], 7089: ["STARZ EDGE"], 7090: ["STARZ IN BLACK"], 7091: ["STARZ KIDS & FAMILY", "STARZ KIDS"],
    6083: ["STARZ ENCORE", "ENCORE"], 10812: ["STARZ ENCORE ACTION", "ENCORE ACTION"], 10814: ["STARZ ENCORE BLACK", "ENCORE BLACK"], 11441: ["STARZ ENCORE FAMILY", "ENCORE FAMILY"],
    11437: ["STARZ ENCORE SUSPENSE", "ENCORE SUSPENSE"], 11435: ["STARZ ENCORE CLASSIC", "ENCORE CLASSIC"], 11615: ["MGM+ HITS", "EPIX HITS"], 11616: ["MGM+ MARQUEE", "EPIX 2"], 33934: ["MGM+ DRIVE IN", "EPIX DRIVE IN"],
    6216: ["CRIME + INVESTIGATION"], 33741: ["SONY MOVIES"], 34659: ["SCREENPIX"], 34660: ["SCREENPIX ACTION"], 34662: ["SCREENPIX VOICES"], 11047: ["MOVIES!"], 35023: ["LX NETWORK", "LX"],
    34881: ["MARQUEE SPORTS NETWORK"], 7542: ["ALTITUDE", "ALTITUDE SPORTS"], 6411: ["MONUMENTAL SPORTS NETWORK", "NBC SPORTS WASHINGTON"], 4695: ["MSG"], 31491: ["MSG 2"], 4792: ["MSG PLUS", "MSG SPORTSNET"],
    6305: ["NBC SPORTS BAY AREA"], 4534: ["NBC SPORTS BOSTON"], 6410: ["NBC SPORTS CALIFORNIA"], 6409: ["NBC SPORTS CHICAGO"], 4713: ["SNY", "SPORTSNET NEW YORK"], 4696: ["YES NETWORK", "YES"],
    11291: ["SPECTRUM SPORTSNET"], 13097: ["SPECTRUM SPORTSNET LA"], 4519: ["SPORTSNET PITTSBURGH", "AT&T SPORTSNET PITTSBURGH"], 10347: ["ESPN DEPORTES"],
    4514: ["FANDUEL SPORTS DETROIT", "FANDUEL SPORTS NETWORK DETROIT", "BALLY SPORTS DETROIT"], 4516: ["FANDUEL SPORTS FLORIDA", "FANDUEL SPORTS NETWORK FLORIDA", "BALLY SPORTS FLORIDA"],
    5697: ["FANDUEL SPORTS INDIANA", "FANDUEL SPORTS NETWORK INDIANA", "BALLY SPORTS INDIANA"], 7280: ["FANDUEL SPORTS KANSAS CITY", "FANDUEL SPORTS NETWORK KANSAS CITY", "BALLY SPORTS KANSAS CITY"],
    11394: ["FANDUEL SPORTS MIDWEST", "FANDUEL SPORTS NETWORK MIDWEST", "BALLY SPORTS MIDWEST"], 12559: ["FANDUEL SPORTS NEW ORLEANS", "BALLY SPORTS NEW ORLEANS"],
    4517: ["FANDUEL SPORTS NORTH", "FANDUEL SPORTS NETWORK NORTH", "BALLY SPORTS NORTH"], 4518: ["FANDUEL SPORTS OHIO", "FANDUEL SPORTS NETWORK OHIO", "BALLY SPORTS OHIO"],
    11520: ["FANDUEL SPORTS OKLAHOMA", "FANDUEL SPORTS NETWORK OKLAHOMA", "BALLY SPORTS OKLAHOMA"], 10273: ["FANDUEL SPORTS SAN DIEGO", "FANDUEL SPORTS NETWORK SAN DIEGO", "BALLY SPORTS SAN DIEGO"],
    5704: ["FANDUEL SPORTS SOCAL", "FANDUEL SPORTS NETWORK SOCAL", "BALLY SPORTS SOCAL"], 4520: ["FANDUEL SPORTS SOUTH", "FANDUEL SPORTS NETWORK SOUTH", "BALLY SPORTS SOUTH"], 4817: ["FANDUEL SPORTS SUN", "FANDUEL SPORTS NETWORK SUN", "BALLY SPORTS SUN"],
}
best = lambda l: max(l, key=lambda x: (bool(re.search(r"\bHD\b", x[0])), bool(re.search(r"\bUSA?\b", x[0])), "East" in x[0], -int(x[1].split("/")[1])))[1]
lines, missing = [], []
for cid, label, kind, _, keys in catalog:
    if cid in ("abc", "nbc", "fox", "pbs", "mynet"):
        continue  # local stations: by call sign
    if cid in FIXED:
        path = by_id.get(str(FIXED[cid]))
    else:
        found = [x for k in [label] + keys.split(",") for x in named.get(norm(k), [])]
        path = best(found) if found else None
    (lines.append((path, list(dict.fromkeys([label.upper()] + keys.split(","))))) if path else missing.append(cid))
for i, names in MORE.items():
    lines.append((by_id[str(i)], names))

calls = {}
MAIN = re.compile(r"^(ABC|CBS|NBC|FOX|CW\+?|The CW|Telemundo|Univision|My ?Network(?:TV)?|My ?TV|ION|.*\bPBS\b.*|.*Public (?:TV|Television).*)\s*(?:HD )?\(([KW][A-Z]{2,3})(?:-(?:TV|DT))?\)")
for n, i in chans:
    m = MAIN.match(n)
    if m:
        rank = (m.group(1) in ("ABC", "CBS", "NBC", "FOX"), bool(re.search(r"\bHD\b", n)))
        if m.group(2) not in calls or rank > calls[m.group(2)][0]:
            calls[m.group(2)] = (rank, i)

if "--check" in sys.argv:
    import datetime
    day = (datetime.datetime.utcnow() - datetime.timedelta(hours=12)).strftime("%Y-%m-%d")
    def shows(path):
        try:
            r = urllib.request.Request(f"https://www.tvpassport.com/tv-listings/stations/{path}/{day}", headers={"User-Agent": "Mozilla/5.0 (Linux; Android) Jarvis"})
            with urllib.request.urlopen(r, timeout=40) as f:
                moved = f.url.rstrip("/").split("/stations/")[1]
                t = f.read().decode("utf-8", "replace")
            return t.count('id="itemheader'), moved, re.findall(r'data-showName="([^"]*)"', t)[:1]
        except Exception as e:
            return -1, str(e), []
    with concurrent.futures.ThreadPoolExecutor(3) as ex:
        for (path, names), (n, moved, first) in zip(lines, ex.map(lambda l: shows(l[0]), lines)):
            if n < 3: print("EMPTY", names[0], path, n, moved)
OUT.write_text("".join(f"{p}|{'|'.join(n)}\n" for p, n in lines) + "".join(f"{i}|#{c}\n" for c, (_, i) in sorted(calls.items())), encoding="utf-8")
print(len(lines), "networks,", len(calls), "local stations,", OUT.stat().st_size, "bytes; no page:", " ".join(missing))
