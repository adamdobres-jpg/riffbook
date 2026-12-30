"""Writes the sounds used by the walkthrough tests and store footage into two folders.

usage: demo-audio.py <documents folder> <tmp folder>
All of it is synthesised here, so there is nothing to license.
"""
import array, math, random, sys, wave

RATE = 44100
BEAT = 60 / 96
random.seed(4)


def pluck(out, start, midi, seconds, level):
    """Karplus-Strong: a burst of noise going round a delay line the length of the string."""
    period = RATE / (440 * 2 ** ((midi - 69) / 12))
    # Averaging delays by half a sample; an all-pass filter makes up the rest, for true pitch.
    length = int(period - 0.6)
    fraction = period - 0.5 - length
    tune = (1 - fraction) / (1 + fraction)
    line = [random.uniform(-1, 1) for _ in range(length)]
    # Soften the pick so it sounds like fingers on nylon.
    for _ in range(3):
        line = [(line[i] + line[i - 1]) / 2 for i in range(length)]
    at = int(start * RATE)
    before = last_in = last_out = 0.0
    for i in range(min(int(seconds * RATE), len(out) - at)):
        k = i % length
        value = line[k]
        smooth = 0.4985 * (value + before)
        before = value
        last_out = tune * (smooth - last_out) + last_in
        last_in = smooth
        line[k] = last_out
        out[at + i] += value * level


def save(path, samples, peak=0.6):
    scale = peak / max(abs(s) for s in samples)
    with wave.open(path, "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", ""))
        out.writeframes(array.array("h", (int(s * scale * 32767) for s in samples)).tobytes())


def blank(seconds):
    return array.array("f", bytes(4 * int(RATE * seconds)))


# Am F C G, strummed quieter for the verse and fuller for the chorus.
CHORDS = [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 52, 55, 60, 64], [43, 50, 55, 59, 62]]


def guitar(seconds, chords):
    out = blank(seconds)
    for beat in range(int(seconds / BEAT)):
        chord, bar = chords[beat // 4 % 4], beat // 4
        loud = 1.0 if bar % 4 >= 2 else 0.6
        accent = 1.0 if beat % 4 == 0 else 0.7
        for n, note in enumerate(chord):
            pluck(out, beat * BEAT + n * 0.012, note, 1.6, loud * accent * 0.2)
    return out


documents, temporary = sys.argv[1:]
save(documents + "/Demo.wav", guitar(24, [CHORDS[2], CHORDS[3], CHORDS[0], CHORDS[1]]))
save(temporary + "/demo-take.wav", guitar(40, CHORDS))
lead = blank(40)
for n, note in enumerate([76, 72, 69, 72, 72, 69, 65, 69, 76, 79, 76, 72, 74, 71, 67, 71] * 4):
    pluck(lead, n * BEAT, note, 1.2, 0.4)
save(temporary + "/demo-layer.wav", lead, 0.45)
string = blank(20)
for n in range(10):
    pluck(string, n * 2, 57 if n else 57 - 0.12, 2, 0.5)
save(temporary + "/demo-tuner.wav", string)
