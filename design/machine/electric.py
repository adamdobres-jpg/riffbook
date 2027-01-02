"""The electric piano's pebbled vinyl (tolex.webp, which tiles) and brushed metal rail (rail.webp)."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur, gaussian_filter1d as along
r = np.random.default_rng(11); n = 512; f = lambda s: (lambda a: a / a.std())(blur(r.normal(size=(n, n)), s, mode='wrap'))
h = blur(np.abs(f(5)) ** .6 * 1.3 + f(3) * .16, 1.1, mode='wrap'); dx, dy = (np.roll(h, 1, a) - np.roll(h, -1, a) for a in (1, 0))
nz = 1 / np.sqrt(1 + (dx * 2.4) ** 2 + (dy * 2.4) ** 2); lit = np.clip((-dx * 2.4 * .45 - dy * 2.4 * .75) * nz + nz * .5, 0, 2)
v = 13 + lit * 22 + np.clip(lit - .8, 0, 1) ** 2 * 150
Image.fromarray(np.clip(v[..., None] * np.array([1.03, 1, .96]), 0, 255).astype('uint8')).resize((360, 360), Image.LANCZOS).save('../../web/art/tolex.webp', quality=78)
b = along(r.normal(size=(48, 760)), 34, 1, mode='wrap'); b = b / b.std() * 6 + r.normal(size=(48, 760)) * 2.5
x = np.linspace(0, 1, 760); b = b + 176 + 34 * np.exp(-((x - .28) / .13) ** 2) + 22 * np.exp(-((x - .74) / .17) ** 2) - 16 * np.exp(-((x - .5) / .1) ** 2)
Image.fromarray(np.clip(b[..., None] * np.array([1, .985, .95]), 0, 255).astype('uint8')).save('../../web/art/rail.webp', quality=82)
