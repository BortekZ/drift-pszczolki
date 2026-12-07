# Dev server: like `python -m http.server`, but tells the browser not to cache, so a plain reload always gets the latest game files.
# Also takes the player's own photos from the menu: POST /upload/<slot> -> data/<slot>.png with the background cut away.
# Usage: python tools/serve.py 8770 <game dir>
import functools, http.server, io, os, sys
from PIL import Image, ImageOps

SLOTS = {'osoba', 'niebo'}  # person in front of Łąkowa 27, face in the sky
MAX = 25 * 1024 * 1024
SESSION = None

def cutout(raw):
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert('RGB')  # phone photos are stored sideways + an EXIF flag
    im.thumbnail((1400, 1400))
    try:
        global SESSION
        from rembg import remove, new_session
        SESSION = SESSION or new_session('u2net_human_seg')  # 170 MB people model, ~1 s per photo on CPU
        im = remove(im, session=SESSION)
        bb = im.getbbox()
        if bb: im = im.crop(bb)
    except Exception as e:  # no rembg: keep the whole photo
        print('cutout skipped:', e, flush=True)
    out = io.BytesIO(); im.save(out, 'PNG'); return out.getvalue()

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        slot = self.path.strip('/').split('/')[-1]
        n = int(self.headers.get('Content-Length', 0))
        if not self.path.startswith('/upload/') or slot not in SLOTS or not 0 < n <= MAX:
            self.send_error(400); return
        try: png = cutout(self.rfile.read(n))
        except Exception as e: self.send_error(415, str(e)); return
        with open(os.path.join(self.directory, 'data', slot + '.png'), 'wb') as f: f.write(png)
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok')

port, root = int(sys.argv[1]), sys.argv[2]
http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(NoCache, directory=root)).serve_forever()
