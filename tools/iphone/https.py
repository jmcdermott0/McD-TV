# The https side of the iPhone test: this branch's Jarvis web app, with its relay pointed here. The relay answers a small
# channel list; the channels themselves come from server.py over plain http. /seed links the app to that provider.
import http.server, json, ssl, sys, os, mimetypes, urllib.parse
IP = sys.argv[1]; S = f'http://{IP}:8080'; ROOT = 'docs/app'
CH = [(1, 'US| ALPHA NEWS HD'), (2, 'US| BRAVO NEWS HD'), (3, 'US| CHARLIE NEWS HD'), (4, 'US| DELTA NEWS HD'), (5, 'US| ECHO NEWS HD'), (6, 'US| FOXTROT NEWS HD'), (7, 'US| GOLF NEWS HD'), (8, 'US| HOTEL NEWS HD')]
def api(u):
    a = urllib.parse.parse_qs(urllib.parse.urlparse(u).query).get('action', [''])[0]
    if a == '': return {'user_info': {'auth': 1, 'status': 'Active', 'allowed_output_formats': ['m3u8', 'ts']}}
    if a == 'get_live_categories': return [{'category_id': '1', 'category_name': 'US| NEWS'}]
    if a == 'get_live_streams': return [{'stream_id': i, 'name': n, 'category_id': '1', 'stream_icon': '', 'epg_channel_id': ''} for i, n in CH]
    return {}
SEED = f"""<script>if(!localStorage.getItem('mcdtv_web_here')){{localStorage.setItem('mcdtv_web_profile','p1');localStorage.setItem('mcdtv_web_here','1');
localStorage.setItem('mcdtv_web_ios_hint','1');localStorage.setItem('mcdtv_web_init',JSON.stringify({{tmdb_key:'x',ts:5,m3u_url:'{S}/get.php?username=u&password=p'}}));}}if(!location.hash)location.hash='#/live'</script>""".encode()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        u = urllib.parse.urlparse(s.path); q = urllib.parse.parse_qs(u.query)
        if u.path == '/iptv': return s.out(json.dumps(api(q['u'][0])).encode(), 'application/json')
        f = os.path.join(ROOT, u.path[5:] or 'index.html')
        if u.path.startswith('/app/') and '..' not in f and os.path.isfile(f):
            b = open(f, 'rb').read()
            if f.endswith('index.html'): b = b.replace(b'<head>', b'<head>' + SEED, 1)
            if f.endswith('core.js'): b = b.replace(b'https://jarvis-relay.jmcdermott0.workers.dev', f'https://{IP}:8443'.encode())
            return s.out(b, 'application/manifest+json' if f.endswith('webmanifest') else mimetypes.guess_type(f)[0] or 'application/octet-stream')
        s.out(b'no', 'text/plain', 404)
    def out(s, b, t, c=200): s.send_response(c); s.send_header('Content-Type', t); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
h = http.server.ThreadingHTTPServer(('0.0.0.0', 8443), H); c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain('cert.pem', 'key.pem'); h.socket = c.wrap_socket(h.socket, server_side=True); h.serve_forever()
