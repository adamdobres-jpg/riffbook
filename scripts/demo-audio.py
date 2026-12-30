"""Writes 24 seconds of synthetic strumming in C at 96 BPM, for the walkthrough tests."""
import array, math, sys, wave

RATE = 44100
beat = 60 / 96
chords = [[48, 52, 55, 60], [43, 47, 50, 55], [45, 48, 52, 57], [41, 45, 48, 53]]
samples = array.array("f", bytes(4 * RATE * 24))
for index in range(int(23 / beat)):
    start = int(index * beat * RATE)
    for note in chords[index // 4 % 4]:
        step = 2 * math.pi * 440 * 2 ** ((note - 69) / 12) / RATE
        for i in range(int(0.6 * RATE)):
            samples[start + i] += 0.06 * math.exp(-i / RATE * 4) * (math.sin(step * i) + math.sin(2 * step * i) / 2)
with wave.open(sys.argv[1], "wb") as out:
    out.setparams((1, 2, RATE, 0, "NONE", ""))
    out.writeframes(array.array("h", (int(max(-1, min(1, s)) * 32767) for s in samples)).tobytes())
