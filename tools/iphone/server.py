# A stand-in IPTV provider for the iPhone simulator test: plain http, no CORS headers, a moving live HLS window
# (H.264/AAC in MPEG-TS), the same channel as .ts, an MP4 and an MKV. Every request is logged with its user agent.
import http.server, os, sys, time
D, PORT = sys.argv[1], int(sys.argv[2]); T0 = time.time(); LOG = open(sys.argv[3], 'a', buffering=1)
# Channel number -> folder of segments, one folder per picture format.
KIND = {'1': 'h264', '2': 'hevc8', '3': 'hevc10', '4': 'h264i', '5': 'h264hi10', '6': 'opengop', '7': 'mpeg2', '8': 'hevcmp4'}
SEGS = {k: sorted(f for f in os.listdir(os.path.join(D, v)) if f.startswith('s')) for k, v in KIND.items()}
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(s, *a): pass
    def do_HEAD(s): s.do_GET(True)
    def do_GET(s, head=False):
        p = s.path.split('?')[0]; LOG.write(f"{time.time()-T0:7.1f} {s.command} {p} range={s.headers.get('Range')} ua={s.headers.get('User-Agent')}\n")
        if p.endswith('.m3u8'):
            c = os.path.basename(p)[:-5]; S = SEGS.get(c)
            if not S: return s.out(b'no', 'text/plain', head, 404)
            k = int((time.time() - T0) / 2); n = len(S); mp = KIND[c] == 'hevcmp4'
            out = ['#EXTM3U', f'#EXT-X-VERSION:{7 if mp else 3}', '#EXT-X-TARGETDURATION:2', f'#EXT-X-MEDIA-SEQUENCE:{k}', f'#EXT-X-DISCONTINUITY-SEQUENCE:{k//n}']
            if mp: out.append(f'#EXT-X-MAP:URI="/hls/{KIND[c]}/init.mp4"')
            for j in range(k, k + 6):
                if j % n == 0 and j > k: out.append('#EXT-X-DISCONTINUITY')
                out += ['#EXTINF:2.0,', f'/hls/{KIND[c]}/' + S[j % n]]
            return s.out('\n'.join(out).encode() + b'\n', 'application/vnd.apple.mpegurl', head)
        f = os.path.join(D, *[x for x in p.split('/')[-2:] if x not in ('..', '.', '')])
        if not os.path.isfile(f): return s.out(b'no', 'text/plain', head, 404)
        t = {'ts': 'video/mp2t', 'mp4': 'video/mp4', 'm4s': 'video/iso.segment', 'mkv': 'video/x-matroska'}[f.rsplit('.', 1)[1]]
        b = open(f, 'rb').read(); r = s.headers.get('Range')
        if r:
            a, e = (r.split('=')[1].split('-') + [''])[:2]; a = int(a or 0); e = min(int(e) if e else len(b) - 1, len(b) - 1)
            return s.out(b[a:e + 1], t, head, 206, {'Content-Range': f'bytes {a}-{e}/{len(b)}'})
        s.out(b, t, head)
    def out(s, b, t, head, code=200, h={}):
        try:
            s.send_response(code); s.send_header('Content-Type', t); s.send_header('Content-Length', str(len(b))); s.send_header('Accept-Ranges', 'bytes')
            for k, v in h.items(): s.send_header(k, v)
            s.end_headers(); head or s.wfile.write(b)
        except OSError: pass
http.server.ThreadingHTTPServer(('0.0.0.0', PORT), H).serve_forever()
