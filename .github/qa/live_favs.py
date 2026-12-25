"""Stars Live TV channels for profile p1 through the internet setup link, like the web app's star does
(relay command live_fav). Usage: live_favs.py <link> <file with one stream URL per line>."""
import sys, time
from setup_link import open_link, post

rid, enc, _ = open_link(sys.argv[1])
urls = [u.strip() for u in open(sys.argv[2]) if u.strip()]
for u in urls:
    post(f"mcdtv-{rid}-in", enc({"cmd": "live_fav", "profile": "p1", "url": u, "on": True}))
    time.sleep(3)  # one at a time, so the favorites keep this order
print(f"sent {len(urls)} favorites")
