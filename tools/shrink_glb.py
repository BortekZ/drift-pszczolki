# Downscale GLB textures (max side N) and re-encode opaque ones as JPEG. Usage: shrink_glb.py in.glb out.glb [N]
import json, struct, sys, io
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
b = open(src, 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20+jl])
bin0 = 20 + jl + 8; binlen = struct.unpack('<I', b[20+jl:24+jl])[0]; blob = b[bin0:bin0+binlen]
views = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0)+v['byteLength']] for v in j['bufferViews']]
for im in j.get('images', []):
    if 'bufferView' not in im: continue
    i = im['bufferView']; img = Image.open(io.BytesIO(views[i])); img.load()
    if max(img.size) > N: img.thumbnail((N, N), Image.LANCZOS)
    has_a = img.mode in ('RGBA', 'LA', 'P') and img.convert('RGBA').getextrema()[3][0] < 255
    out = io.BytesIO()
    if has_a: img.convert('RGBA').save(out, 'PNG', optimize=True); im['mimeType'] = 'image/png'
    else: img.convert('RGB').save(out, 'JPEG', quality=85); im['mimeType'] = 'image/jpeg'
    if len(out.getvalue()) < len(views[i]) or im['mimeType'] != 'image/png': views[i] = out.getvalue()
    else: im['mimeType'] = 'image/png' if views[i][:4] == b'\x89PNG' else 'image/jpeg'
new = bytearray()
for v, data in zip(j['bufferViews'], views):
    while len(new) % 4: new.append(0)
    v['byteOffset'] = len(new); v['byteLength'] = len(data); new += data
while len(new) % 4: new.append(0)
j['buffers'][0]['byteLength'] = len(new)
js = json.dumps(j, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
total = 12 + 8 + len(js) + 8 + len(new)
open(dst, 'wb').write(struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(new), 0x004E4942) + bytes(new))
print(dst, len(b)//1024, '->', total//1024, 'KB')
