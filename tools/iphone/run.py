# Drives Safari in the iPhone simulator: opens the real Jarvis page (https) and tries each way of playing a plain http
# channel. What played is proven by the stand-in provider's log (segments asked for over time) and by screenshots.
import json, subprocess, sys, time, urllib.request
IP, UDID, LOG, OUT = sys.argv[1:5]; W = 'http://127.0.0.1:4567'; APP = 'https://jmcdermott0.github.io/McD-TV/app/'; S = f'http://{IP}:8080'
def call(m, p, b=None):
    r = urllib.request.Request(W + p, method=m, data=None if b is None else json.dumps(b).encode(), headers={'Content-Type': 'application/json'})
    try: return json.load(urllib.request.urlopen(r, timeout=180))['value']
    except urllib.error.HTTPError as e: return {'HTTPERR': e.read().decode()[:300]}
c = call('POST', '/session', {'capabilities': {'alwaysMatch': {'browserName': 'safari', 'platformName': 'iOS', 'safari:useSimulator': True, 'safari:deviceUDID': UDID}}})
print('SESSION', json.dumps(c)[:500]); sid = c['sessionId']; P = f'/session/{sid}'
js = lambda s: call('POST', P + '/execute/sync', {'script': s, 'args': []})
shot = lambda n: subprocess.run(['xcrun', 'simctl', 'io', UDID, 'screenshot', f'{OUT}/{n}.png'], capture_output=True)
lines = lambda: open(LOG).read().splitlines()
def tryit(name, how, wait=22):
    call('POST', P + '/url', {'url': APP}); time.sleep(4); a = len(lines()); t = time.time()
    print(f'\n=== {name}\nscript:', how(S)); print('returned:', js(how(S))); time.sleep(8); shot(name + '-8s'); time.sleep(wait - 8); shot(name + '-end')
    new = lines()[a:]; seg = [l for l in new if '/hls/' in l or '.mp4' in l or '.mkv' in l]
    print('url now:', call('GET', P + '/url')); print(f'requests: {len(new)}, video requests: {len(seg)}'); print('\n'.join(new[:3] + ['...'] + new[-3:]))
    print('page:', js("const v=document.querySelector('video');return JSON.stringify({href:location.href.slice(0,60),v:v&&{t:v.currentTime,ready:v.readyState,paused:v.paused,err:v.error&&v.error.code+' '+v.error.message}})"))
print('page secure:', (call('POST', P + '/url', {'url': APP}), js('return isSecureContext+" "+navigator.userAgent'))[1])
tryit('1-video-tag-inside-jarvis', lambda s: f"const v=document.createElement('video');v.muted=true;v.playsInline=true;v.autoplay=true;v.controls=true;v.style='position:fixed;inset:0;width:100%;z-index:999';v.src='{s}/live.m3u8';document.body.append(v);v.play().catch(e=>window.__e=String(e));return 1")
tryit('2-open-link-m3u8', lambda s: f"location.href='{s}/live.m3u8';return 1")
tryit('3-open-link-ts', lambda s: f"location.href='{s}/movie.ts';return 1")
tryit('4-open-link-mp4', lambda s: f"location.href='{s}/movie.mp4';return 1")
tryit('5-open-link-mkv', lambda s: f"location.href='{s}/movie.mkv';return 1")
call('DELETE', P)
