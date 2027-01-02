"""Makes web/sounds/electric from the jRhodes3d recordings by Jeff Learman (CC BY 4.0).
Get the files named in jRhodes3d-mono-no-xfade.sfz from https://github.com/sfzinstruments/jlearman.jRhodes3d, then:
  python3 scripts/build-electric.py folder-of-flacs
Three of the five touches, put in tune, evened out to sit level with the piano, trimmed, and made into MP3."""
import glob, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.signal import bilinear, lfilter
RATE = 44100
SOUNDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web', 'sounds')
def read(path): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
def cents_out(x, midi):
    want = 440 * 2 ** ((midi - 69) / 12); part = x[int(.25 * RATE):int(2.25 * RATE)]; n = 1 << 20
    s = np.abs(np.fft.rfft(part * np.hanning(len(part)), n)); lo, hi = (int(want * 2 ** (c / 1200) * n / RATE) for c in (-80, 80))
    return 1200 * np.log2((lo + s[lo:hi].argmax()) * RATE / n / want)
# As loud as an ear would call it: the lows count for less.
def weighted(x):
    a, b, c, d = (2 * np.pi * f for f in (20.598997, 107.65265, 737.86223, 12194.217))
    num, den = [d * d * 1.2589, 0, 0, 0, 0], np.polymul(np.polymul([1, 2 * d, d * d], [1, 2 * a, a * a]), np.polymul([1, c], [1, b]))
    return lfilter(*bilinear(num, den, RATE), x)
def loudness(x): i = int(np.argmax(np.abs(x) > np.abs(x).max() * .03)); return 20 * np.log10(np.sqrt((weighted(x)[i:i + int(.6 * RATE)] ** 2).mean()))
def work(job):
    (midi, touch), path, goal = job; x = read(path); out = cents_out(x, midi)
    i = np.arange(0, len(x) - 1, 2 ** (-out / 1200)); x = np.interp(i, np.arange(len(x)), x) if abs(out) > .5 else x
    x = x[max(0, int(np.argmax(np.abs(x) > np.abs(x).max() * .02)) - 60):]
    x = x[:int(RATE * np.interp(midi, [29, 60, 96], [9, 7.5, 3.5]))].copy(); fade = int(.8 * RATE); x[-fade:] *= np.linspace(1, 0, fade) ** 2; x[:40] *= np.linspace(0, 1, 40)
    was = loudness(x); x *= 10 ** ((goal - was) / 20); top = np.abs(x).max(); x *= min(1, .93 / top)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '6', '-map_metadata', '-1', f'{SOUNDS}/electric/{midi}-{touch}.mp3'], input=x.astype(np.float32).tobytes(), check=True)
    return midi, touch, round(out, 1), round(goal - was, 1), round(top, 2), round(loudness(x), 1)
if __name__ == '__main__':
    have = {(int(m[1]), int(m[2])): p for p in glob.glob(sys.argv[1] + '/*.flac') if (m := re.search(r'A_(\d+)__\w+?_(\d)\.flac', p))}
    notes = sorted({n for n, _ in have}); pick = lambda n, tries: next(have[n, t] for t in tries if (n, t) in have)
    with ThreadPoolExecutor(6) as pool:
        # How loud the piano is at each touch, for this to match.
        level = {t: float(np.median(list(pool.map(lambda n: loudness(read(f'{SOUNDS}/piano/{n}-{t}.mp3')), (48, 54, 60, 66, 72))))) for t in range(3)}; print('piano', level)
        jobs = [((n, t), pick(n, tries), level[t]) for n in notes for t, tries in enumerate([(4, 5) if n > 35 else (3, 4), (2, 3), (1, 2)])]
        for r in pool.map(work, jobs): print(*r)
