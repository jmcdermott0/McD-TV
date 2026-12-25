"""The internet setup link's wire format, shared by the QA scripts: AES-GCM over raw deflate, sent through ntfy."""
import base64, json, os, urllib.request, zlib
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def open_link(link):
    """Returns (relay id, enc, dec) for a setup link."""
    rid, k = link.strip().split("#", 1)[1].split(".", 1)
    key = AESGCM(base64.urlsafe_b64decode(k + "=" * (-len(k) % 4)))

    def enc(obj):
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        z = c.compress(json.dumps(obj).encode()) + c.flush()
        iv = os.urandom(12)
        return "v1:" + base64.urlsafe_b64encode(iv + key.encrypt(iv, z, None)).decode().rstrip("=")

    def dec(m):
        try:
            raw = base64.urlsafe_b64decode(m[3:] + "=" * (-len(m[3:]) % 4))
            return json.loads(zlib.decompress(key.decrypt(raw[:12], raw[12:], None), -15))
        except Exception:
            return None

    return rid, enc, dec


def post(topic, body):
    urllib.request.urlopen(urllib.request.Request("https://ntfy.sh/" + topic, data=body.encode(), method="POST"), timeout=20).read()
