"""End-to-end test of the internet setup link: encrypt a command like the Control page does,
send it through ntfy, and check the TV applied it and answered."""
import json, sys, time, urllib.request
from setup_link import open_link, post

rid, enc, dec = open_link(sys.argv[1])

out = []
def result(ok, name):
    out.append(("PASS  " if ok else "FAIL  ") + name)
    print(out[-1])

start = time.time()
post(f"mcdtv-{rid}-in", enc({"cmd": "set", "data": {"websites": [["Relay QA", "https://relay.example"]]}}))
got = None
while time.time() - start < 90 and not got:
    time.sleep(4)
    txt = urllib.request.urlopen(f"https://ntfy.sh/mcdtv-{rid}-out/json?poll=1&since=5m", timeout=20).read().decode()
    for line in txt.strip().splitlines():
        ev = json.loads(line)
        s = dec(ev.get("message", "")) if ev.get("event") == "message" else None
        if s and s.get("note") == "Saved on the TV" and ["Relay QA", "https://relay.example"] in s.get("websites", []):
            got = s
result(bool(got), "Internet setup link: TV received an encrypted change and confirmed it")
page = urllib.request.urlopen("http://127.0.0.1:8642/", timeout=10).read().decode()
result("Relay QA" in page, "Internet setup link: change is saved on the TV")
with open("qa-out/results.txt", "a") as f:
    f.write("\n".join(out) + "\n")
sys.exit(0 if all(l.startswith("PASS") for l in out) else 1)
