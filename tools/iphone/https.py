# The https side: a page like Jarvis's (Home Screen app) with one button per way of playing.
import http.server, ssl, sys
IP = sys.argv[1]; S = f'http://{IP}:8080'
PAGE = f'''<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><meta name=apple-mobile-web-app-capable content=yes><meta name=mobile-web-app-capable content=yes><link rel=manifest href=/m.json><title>JarvisTest</title>
<body style="background:#050608;color:#2ee;font:20px sans-serif;padding:80px 20px"><p id=m></p>
<button id=a style="padding:20px;margin:8px">LIVE</button><button id=b style="padding:20px;margin:8px">BLANK</button><button id=c style="padding:20px;margin:8px">MP4</button><button id=d style="padding:20px;margin:8px">MKV</button><button id=e style="padding:20px;margin:8px">TS</button>
<script>m.textContent='standalone '+navigator.standalone+' secure '+isSecureContext;
a.onclick=()=>location.href='{S}/live.m3u8';b.onclick=()=>window.open('{S}/live.m3u8','_blank');c.onclick=()=>location.href='{S}/movie.mp4';d.onclick=()=>location.href='{S}/movie.mkv';addEventListener('pageshow',e=>{{m.textContent+=' | shown'+(e.persisted?' (kept)':' (new)')+' n='+(sessionStorage.n=+(sessionStorage.n||0)+1)}});e.onclick=()=>location.href='{S}/movie.ts'</script>'''.encode()
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        b, t = (b'{"name":"JarvisTest","short_name":"JarvisTest","display":"standalone","start_url":"/","scope":"/"}', 'application/manifest+json') if s.path == '/m.json' else (PAGE, 'text/html')
        s.send_response(200); s.send_header('Content-Type', t); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
h = http.server.ThreadingHTTPServer(('0.0.0.0', 8443), H); c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain('cert.pem', 'key.pem'); h.socket = c.wrap_socket(h.socket, server_side=True); h.serve_forever()
