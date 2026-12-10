"""Stack PNGs vertically (Blender): blender -b --python stack.py -- out.png a.png b.png ..."""
import sys, bpy
import numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
out, ins = a[0], a[1:]
imgs = []
for p in ins:
    im = bpy.data.images.load(p)
    w, h = im.size
    x = np.empty(w * h * 4, dtype=np.float32)
    im.pixels.foreach_get(x)
    imgs.append(x.reshape(h, w, 4))
W = max(i.shape[1] for i in imgs)
H = sum(i.shape[0] for i in imgs)
sheet = np.ones((H, W, 4), dtype=np.float32)
y = H
for im in imgs:
    y -= im.shape[0]
    sheet[y:y + im.shape[0], :im.shape[1]] = im
img = bpy.data.images.new('s', W, H, alpha=True)
img.pixels.foreach_set(sheet.ravel())
img.filepath_raw = out
img.file_format = 'PNG'
img.save()
