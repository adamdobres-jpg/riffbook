# Makes web/sounds/drums-2/kit.mp3 and web/grooves.js. Usage: build-drums.py <virtuosity_drums checkout> <groove-v1.0.0-midionly.zip> <swirly-drums checkout>
# The kit: https://github.com/sfzinstruments/virtuosity_drums (CC0). The brushes: https://github.com/sfzinstruments/karoryfer.swirly-drums (CC0). The playing: https://magenta.tensorflow.org/datasets/groove (CC BY 4.0).
import json, os, struct, subprocess, sys, zipfile
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly

KIT, ZIP, SWIRLY = sys.argv[1], zipfile.ZipFile(sys.argv[2]), sys.argv[3]
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web')
RATE = 44100

# Softest layer first. Hits in one layer take turns, so that no two in a row are the same. Then how long each may ring, and how much of each microphone.
turns = lambda vels, n: [[f'vl{v}_rr{r + 1}' for r in range(n)] for v in vels]
MICS = dict(kickmic=0.0, snaremic=0.0, oh=1.0, room=0.35)
PIECES = {
    'kick': ('kick', 'kick_snoff', turns((1, 2, 3, 4), 3), 0.7, dict(kickmic=1.0, oh=0.7)),
    'snare': ('snare', 'snare_center', [['vl2', 'vl3'], ['vl7', 'vl8'], ['vl13', 'vl14'], ['vl19', 'vl20'], ['vl25', 'vl26'], ['vl31', 'vl32', 'vl33']], 0.8, dict(snaremic=0.8)),
    'stick': ('snare', 'snare_crossstick', [['vl5', 'vl6'], ['vl9', 'vl10'], ['vl13', 'vl14', 'vl15']], 0.5, dict(snaremic=0.8)),
    'hat': ('hh', 'hh_closed', turns((1, 2, 3, 4), 3), 0.35, {}),
    'half': ('hh', 'hh_half', turns((2, 3, 4), 2), 1.1, {}),
    'open': ('hh', 'hh_open', turns((2, 3, 4), 2), 1.8, {}),
    'pedal': ('hh', 'hh_pedal', turns((1, 2, 3), 2), 0.35, {}),
    'ride': ('ride', 'ride_ride', turns((1, 2, 3), 3), 2.4, {}),
    'crash': ('crash', 'crash_crash', turns((2, 3), 2), 3.6, {}),
    'high': ('htom', 'htom_center', [['vl4'], ['vl8', 'vl9'], ['vl13', 'vl14']], 1.1, {}),
    'low': ('ltom', 'ltom_center', [['vl4'], ['vl8', 'vl9'], ['vl13', 'vl14']], 1.3, dict(kickmic=0.3)),
    'brush': ('brush', '', turns((4, 6, 8, 10, 11, 12), 4), 0.6, {}),
}
# A brush on the snare, heard from above with a little of the wires beneath. The swish of it is brought out, as it's easily lost on a phone.
def brush(which, ring):
    mic = lambda side: sf.read(os.path.join(SWIRLY, 'Samples', 'snare_main', f'snare_hit_{which}_{side}.wav'), always_2d=True)[0].mean(1)
    top, under = mic('top'), mic('btm')
    n = min(len(top), len(under)); x = top[:n] + 0.5 * under[:n]
    x = sosfilt(butter(2, 90, 'high', fs=RATE, output='sos'), x)
    x = x + 0.9 * sosfilt(butter(1, 2500, 'high', fs=RATE, output='sos'), x)
    return trim(x, ring, 0.15)
def hit(folder, stem, which, ring, mics):
    if folder == 'brush': return brush(which, ring)
    total = None
    for mic, level in {**MICS, **mics}.items():
        if not level: continue
        where = os.path.join(KIT, 'Samples', mic, folder)
        x, rate = sf.read(os.path.join(where, next(f for f in os.listdir(where) if f.endswith(f'_{stem}_{which}.flac'))), always_2d=True)
        x = x.mean(1) * level
        if rate != RATE: x = resample_poly(x, RATE, rate)
        if total is None: total = x
        else:
            if len(x) > len(total): total, x = x, total
            total = total.copy(); total[:len(x)] += x
    total = sosfilt(butter(2, 32 if folder == 'kick' else 55, 'high', fs=RATE, output='sos'), total)
    return trim(total, ring, 0.08)
# From just before the stick lands.
def trim(total, ring, landed):
    start = max(0, int(np.argmax(np.abs(total) > np.abs(total).max() * landed)) - int(RATE * 0.002))
    out = total[start:start + int(ring * RATE)].copy()
    fade = min(len(out), int(RATE * min(0.5, ring * 0.4)))
    out[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    out[:44] *= np.linspace(0, 1, 44)
    return out

# How loud the hardest hit of each piece is, in dB. The real kit is louder and softer than a phone can show, so the softer layers are brought halfway up.
LOUD = dict(kick=-5, snare=-3, stick=-7, hat=-9, half=-8, open=-8, pedal=-16, ride=-9, crash=-7, high=-5, low=-5, brush=-3)
GAP, sound, at, kit = int(RATE * 0.12), [], 0, {}
for name, (folder, stem, layers, ring, mics) in PIECES.items():
    kit[name] = []
    hits = [[hit(folder, stem, which, ring, mics) for which in layer] for layer in layers]
    peak = lambda layer: np.mean([20 * np.log10(np.abs(x).max()) for x in layer]); top = peak(hits[-1])
    for layer in hits:
        spots, up = [], LOUD[name] + (peak(layer) - top) / 2 - peak(layer)
        for x in layer:
            x = x * 10 ** (up / 20)
            spots.append([round(at / RATE, 4), round(len(x) / RATE, 3)])
            sound += [x, np.zeros(GAP)]; at += len(x) + GAP
        kit[name].append(spots)
sound = np.concatenate(sound); sound *= 0.94 / np.abs(sound).max()
os.makedirs(os.path.join(WEB, 'sounds', 'drums-2'), exist_ok=True)
sf.write('/tmp/kit.wav', sound, RATE, subtype='FLOAT')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', '/tmp/kit.wav', '-c:a', 'libmp3lame', '-b:a', '128k', os.path.join(WEB, 'sounds', 'drums-2', 'kit.mp3')], check=True)
os.remove('/tmp/kit.wav')
print(f'{at / RATE:.0f} s of hits')

def notes(name):
    b = ZIP.read(next(n for n in ZIP.namelist() if n.endswith(name))); per, i, out = struct.unpack('>H', b[12:14])[0], 14, []
    while i < len(b):
        p = i + 8; end = p + struct.unpack('>I', b[i + 4:i + 8])[0]; t = status = 0
        def number(p):
            x = 0
            while True:
                c = b[p]; p += 1; x = x << 7 | c & 127
                if c < 128: return x, p
        while p < end:
            d, p = number(p); t += d
            if b[p] & 128: status = b[p]; p += 1
            if status == 255: n, p = number(p + 1); p += n
            elif status in (240, 247): n, p = number(p); p += n
            elif status >> 4 in (12, 13): p += 1
            else:
                if status >> 4 == 9 and b[p + 1]: out.append((t / per, b[p], b[p + 1]))
                p += 2
        i = end
    return sorted(out)
NAMES = {36: 'kick', 38: 'snare', 40: 'snare', 37: 'stick', 42: 'hat', 22: 'hat', 44: 'pedal', 46: 'open', 26: 'half', 51: 'ride', 59: 'ride', 53: 'ride', 49: 'crash', 57: 'crash', 55: 'crash', 52: 'crash', 48: 'high', 50: 'high', 45: 'low', 47: 'low', 43: 'low', 58: 'low'}
ORDER = list(PIECES)

# Each is eight bars of someone really playing, kept just as early, late, soft and loud as it was played. level: evens the feels out, as some are played more gently. beats: how many to a bar, and per: how many quarter notes each is.
def groove(label, about, file, bars, beats, per, bpm, level, change=lambda piece, loud, beat: piece):
    played, size, out = notes(file), beats * per, []
    off = lambda t: t - round(t / per) * per
    for bar in bars:
        # Over a whole song a drummer drifts a little ahead of the click or behind it. That is taken out bar by bar, and what is left is the feel.
        main = [off(t) for t, key, loud in played if NAMES.get(key) in ('kick', 'snare') and loud > 50 and -0.12 * per <= t - bar * size < size - 0.12 * per and abs(off(t)) < 0.2 * per]
        lean, hits = float(np.median(main)), []
        for t, key, loud in played:
            beat = (t - lean - bar * size) / per
            # A hit that is a little early for the bar belongs to it all the same.
            if not -0.12 / per <= beat < beats - 0.12 / per: continue
            piece = key in NAMES and change(NAMES[key], loud, beat)
            if isinstance(piece, tuple): piece, loud = piece
            if piece and loud > 8: hits.append([ORDER.index(piece), round(beat, 3), loud])
        out.append(hits)
    return dict(label=label, about=about, beats=beats, bpm=bpm, level=level, bars=out)
back = lambda beat: abs(beat % 2 - 1) < 0.2
def brushed(piece, loud, beat):
    if piece == 'snare': return 'brush', min(127, round(loud * 1.3)) if back(beat) else round(loud * 0.8)
    if piece in ('hat', 'half', 'open'): return None if back(beat) else ('brush', round(loud * 0.5))
    return 'kick' if piece == 'kick' else None
GROOVES = {
    # Both hands are on the snare with brushes: what was the hi-hat is light strokes, and the backbeat is a slap. Nothing else but the kick.
    'folk': groove('Folk', 'Brushes', 'drummer7/eval_session/3_soul-groove3_86_beat_4-4.mid', [6, 7, 8, 9, 10, 11, 12, 13], 4, 1, 92, 1, brushed),
    'rock': groove('Rock', 'Steady', 'drummer9/session1/1_rock_100_beat_4-4.mid', [13, 14, 15, 16, 17, 18, 14, 5], 4, 1, 100, 1),
    'six': groove('Ballad', 'In 6/8', '5_rock_60_beat_6-8.mid', [13, 14, 15, 16, 17, 18, 19, 20], 6, 0.5, 150, 1),
}
js = lambda v: json.dumps(v, separators=(',', ':'))
with open(os.path.join(WEB, 'grooves.js'), 'w') as f:
    f.write('// Made by scripts/build-drums.py. See sounds/CREDITS.txt for who played it.\n// Where each hit is in the recording of the kit, as [from, how long] in seconds: softest first, with a few of each to take turns.\n')
    f.write(f'export const KIT = {js(kit)};\nexport const PIECES = {js(ORDER)};\n')
    f.write('// Eight bars each, with every hit as [piece, beat, how hard out of 127].\nexport const GROOVES = {\n' + ''.join(f'  {k}: {js(v)},\n' for k, v in GROOVES.items()) + '};\n')
