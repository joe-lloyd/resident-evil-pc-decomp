"""The trailer's music: one minute, 36 bars of 50 frames, on the mod's own themes.

  python3 score.py <sample cache> <out.wav>

The dawn chords (music/sketches/dawn.js) down a tone, then the mine chase
(chase.js) from a murmur to full, then the station's piano and the partner's
recorder phrase over the title. A bar is chase.js's own, 1.6667 s, so a cut on
a bar or a half bar is a cut on a whole film frame.

<sample cache> is where music/render.ts keeps its VCSL samples (CC0), named by
the hash of their address: ~/.cache/rebecca-music. Needs numpy.
"""
import hashlib
import os
import sys
import wave

import numpy as np

CACHE, OUT = sys.argv[1:3]
RATE = 48000
BAR = 80000
BARS = 36
N = BAR * BARS
VCSL = "https://raw.githubusercontent.com/sgossner/VCSL/master/"
PINNED = "https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/"
rng = np.random.default_rng(24071998)
t = np.arange(N) / RATE


def index():
    """Every sample the cache holds, by its file name."""
    import json
    import urllib.parse
    held = {f: os.path.join(CACHE, f) for f in os.listdir(CACHE)}
    maps = [p for p in held.values() if open(p, "rb").read(1) == b"{"]
    found = {}
    for m in maps:
        for key, value in json.load(open(m)).items():
            if key == "_base":
                continue
            for group in value.values() if isinstance(value, dict) else [value]:
                for p in group if isinstance(group, list) else [group]:
                    for url in {base + way for base in (VCSL, PINNED) for way in (p, urllib.parse.quote(p), urllib.parse.quote(urllib.parse.unquote(p)))}:
                        h = hashlib.sha256(url.encode()).hexdigest()
                        if h in held:
                            found[urllib.parse.unquote(p.split("/")[-1])] = held[h]
    return found


FILES = index()


def load(name):
    with wave.open(FILES[name]) as w:
        n, ch, width, rate = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = np.frombuffer(w.readframes(n), np.uint8).reshape(-1, width)
    full = np.zeros((len(raw), 4), np.uint8)
    full[:, 4 - width:] = raw
    a = full.view("<i4").astype(np.float64).reshape(-1, ch) / 2**31
    a = np.repeat(a, 2, 1) if ch == 1 else a[:, :2]
    start = np.argmax(np.abs(a).max(1) > 0.02 * np.abs(a).max())
    a = a[max(0, start - 64):]
    return a / np.abs(a).max(), rate


SAMPLES = {}
NOTE = {"c": 0, "d": 2, "e": 4, "f": 5, "g": 7, "a": 9, "b": 11}


def midi(name):
    acc = {"#": 1, "b": -1}.get(name[1:2], 0)
    return NOTE[name[0]] + acc + 12 * (int(name[-1]) + 1)


def hz(name):
    return 440 * 2 ** ((midi(name) - 69) / 12)


def pitched(sample, semitones):
    if sample not in SAMPLES:
        SAMPLES[sample] = load(sample)
    a, rate = SAMPLES[sample]
    step = rate / RATE * 2 ** (semitones / 12)
    at = np.arange(0, len(a) - 1, step)
    return np.stack([np.interp(at, np.arange(len(a)), a[:, c]) for c in (0, 1)], 1)


def put(bus, bar, sound, gain, pan=0.0, hold=None, fade=0.4, attack=0.0):
    """Lay a sound on a bus at a bar (a fraction is a beat), cut after `hold` bars."""
    at = int(round(bar * BAR))
    s = sound
    if hold is not None:
        n, f = int(hold * BAR), int(fade * RATE)
        s = s[: n + f].copy()
        if len(s) > n:
            s[n:] *= np.linspace(1, 0, len(s) - n)[:, None] ** 2
    if attack:
        n = min(len(s), int(attack * RATE))
        s = s.copy()
        s[:n] *= np.linspace(0, 1, n)[:, None]
    s = s[: max(0, N - at)]
    bus[at:at + len(s)] += s * gain * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 1.414


def lowpass(x, cut, order=2):
    f = np.fft.rfft(x, axis=0)
    w = np.fft.rfftfreq(len(x), 1 / RATE)
    g = 1 / np.sqrt(1 + (w / cut) ** (2 * order))
    return np.fft.irfft(f * (g[:, None] if x.ndim == 2 else g), len(x), axis=0)


def highpass(x, cut, order=2):
    return x - lowpass(x, cut, order)


def saw(freq, n):
    p = (np.arange(n) * freq / RATE + rng.random()) % 1
    return 2 * p - 1


def swell(points):
    """A level over the whole piece from (bar, value) pairs."""
    xs, ys = zip(*points)
    return np.interp(np.arange(N) / BAR, xs, ys)


def bus():
    return np.zeros((N, 2))


def pad(out, bar, bars, notes, gain, cut=900, attack=1.6, release=2.2):
    n = int(bars * BAR + release * RATE)
    env = np.minimum(1, np.arange(n) / (attack * RATE))
    env *= np.minimum(1, (n - np.arange(n)) / (release * RATE))
    for ch, side in ((0, -1), (1, 1)):
        v = sum(saw(hz(k) * 2 ** (side * d / 1200), n) for k in notes for d in (4, 9))
        v = lowpass(v, cut) * env * gain / len(notes)
        at = int(bar * BAR)
        m = min(n, N - at)
        out[at:at + m, ch] += v[:m]


def boom(start=70, end=30, length=3.2):
    n = int(length * RATE)
    s = np.arange(n) / RATE
    f = end + (start - end) * np.exp(-s * 9)
    body = np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-s * 1.5)
    crack = lowpass(rng.normal(0, 1, n), 900) * np.exp(-s * 16) * 1.6
    b = np.tanh((body + crack) * 1.6)
    return np.stack([b, b], 1)


def riser(bars):
    n = int(bars * BAR)
    x = np.arange(n) / n
    noise = np.stack([rng.normal(0, 1, n) for _ in (0, 1)], 1)
    lo, hi = lowpass(noise, 500), highpass(lowpass(noise, 7000), 700)
    tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (x * 2.0)) / RATE) * 0.25
    return (lo * (1 - x)[:, None] + hi * x[:, None] + tone[:, None]) * (x**2.6)[:, None]


pads, keys, drive, drums, air, hits = (bus() for _ in range(6))

# The wind of the ridge: under everything until the chase, and after it.
wind = np.stack([rng.normal(0, 1, N) for _ in (0, 1)], 1)
gust = 0.6 + 0.4 * np.sin(2 * np.pi * t / 7.3) * np.sin(2 * np.pi * t / 4.1 + 1)
air += highpass(lowpass(wind, 620), 140) * (gust * swell([(0, 0), (0.6, 0.5), (8, 0.35), (11, 0.12), (19.4, 0.05), (19.5, 0), (29.9, 0), (30, 0.5), (32, 0.25), (34, 0.3), (35.7, 0)]))[:, None]

# Dawn: two and a half bars to a chord, and the harp far apart.
for i, chord in enumerate((["d2", "a2", "f3"], ["bb1", "f2", "d3"], ["g1", "d2", "bb2"], ["a1", "e2", "c#3"])):
    pad(pads, i * 2.5, 2.5, chord, 0.85)
def harp(bar, note, gain=0.5, pan=0.2):
    name, base = min((("KSHarp_A4_mf1.wav", "a4"), ("KSHarp_C5_mf1.wav", "c5"), ("KSHarp_E5_mf1.wav", "e5"), ("KSHarp_F4_mf1.wav", "f4")), key=lambda s: abs(midi(s[1]) - midi(note)))
    put(keys, bar, pitched(name, midi(note) - midi(base)), gain, pan)
def steinway(bar, note, gain=0.6, pan=-0.1):
    name, base = min((("JHPiano_Sus_Close_D1_vl4_rr1.wav", "d1"), ("JHPiano_Sus_Close_C2_vl4_rr1.wav", "c2"), ("JHPiano_Sus_Close_A#2_vl4_rr1.wav", "a#2"), ("JHPiano_Sus_Close_E3_vl4_rr1.wav", "e3"), ("JHPiano_Sus_Close_C4_vl4_rr1.wav", "c4")), key=lambda s: abs(midi(s[1]) - midi(note)))
    put(keys, bar, pitched(name, midi(note) - midi(base)), gain, pan)
for b, k in ((0.75, "a4"), (2.0, "f4"), (3.25, "d5"), (4.5, "bb4"), (6.0, "g4"), (7.0, "e5"), (8.25, "c#5")):
    harp(b, k, 0.42, 0.35 if b % 1 else -0.25)
for b, k in ((0.0, "d2"), (2.5, "bb1"), (5.0, "g1"), (7.5, "a1")):
    steinway(b, k, 0.5)

# The chase: her ostinato, opening as it goes; an octave joins when it breaks.
STEPS = [(0, "d2"), (1, "d2"), (2, "d2"), (2.5, "d2"), (3, "eb2"), (4, "d2"), (5, "d2"), (6, "d2"), (6.5, "d2"), (7, "c2")]
def ostinato(first, last, gain, cut, up=0):
    for b in range(first, last):
        for s, k in STEPS:
            n = int(0.34 * RATE)
            e = np.exp(-np.arange(n) / RATE / 0.085)
            x = (b - first + s / 8) / max(1, last - first)
            c = cut[0] * (cut[1] / cut[0]) ** x
            v = np.stack([lowpass(saw(hz(k) * 2 ** (up + d / 1200), n) + 0.5 * saw(hz(k) * 2 ** up * 0.5, n), c) * e for d in (-6, 6)], 1)
            put(drive, b + s / 8, v, gain * (1.25 if s in (0, 4) else 1.0))
ostinato(10, 18, 0.42, (260, 1100))
ostinato(20, 30, 0.62, (1300, 3000))
ostinato(24, 30, 0.22, (1800, 4200), up=1)

def timpani(bar, note, gain):
    put(drums, bar, pitched("Timpani1_Hit_v2_rr1_Sum.wav", midi(note) - midi("d2")), gain, hold=0.9, fade=0.6)
def anvil(bar, gain, pan=0.3):
    put(drums, bar, pitched("Anvil_Hit1_v1_rr1_Mid.wav", -12), gain, pan)
def slit(bar, gain):
    put(drums, bar, pitched("LogDrumHi_MedM_v3_rr1_Sum.wav", -4), gain, -0.3)
for b in range(10, 18):
    timpani(b, "d2", 0.55 + 0.03 * (b - 10))
    if b >= 14:
        timpani(b + 5 / 8, "d2", 0.4)
        slit(b + 0.25, 0.3); slit(b + 0.75, 0.3)
    if b % 4 == 1:
        anvil(b + 0.5, 0.16)
for b in range(20, 30):
    for s, g in ((0, 1.0), (3, 0.75), (5, 0.85)):
        timpani(b + s / 8, "d2", g)
    if b >= 25:
        timpani(b + 7 / 8, "c2", 0.7)
    slit(b + 0.25, 0.45); slit(b + 0.75, 0.45)
    if b % 2 == 0:
        anvil(b, 0.34)
    if b >= 24 and b % 2 == 1:
        anvil(b + 0.5, 0.26, -0.3)

# The bowed cluster, a semitone apart, over the build and the last half of the chase.
def bow(bar, note, bars, gain, pan):
    name, base = min((("BowedPsaltery_C5_Main_LongBow_rr1.wav", "c5"), ("BowedPsaltery_D5_Main_LongBow_rr2.wav", "d5")), key=lambda s: abs(midi(s[1]) - midi(note)))
    put(keys, bar, lowpass(pitched(name, midi(note) - midi(base)), 3200, 1), gain, pan, hold=bars, attack=0.25)
for b, two in ((14, ("d5", "eb5")), (16, ("c#5", "d5")), (22, ("d5", "eb5")), (24, ("c#5", "d5")), (26, ("d5", "eb5")), (28, ("eb5", "f5"))):
    for k, p in zip(two, (-0.5, 0.5)):
        bow(b, k, 1.7, 0.15 if b < 20 else 0.2, p)
for i, chord in enumerate((["d2", "a2"], ["bb1", "f2"], ["g1", "d2"], ["bb1", "f2"], ["a1", "e2"])):
    pad(pads, 20 + i * 2, 2, chord, 0.8, 1400, 0.1, 0.4)

# The floor goes; then the title.
put(hits, 17, riser(1), 0.36)
put(hits, 18, boom(), 1.0)
put(hits, 18, pitched("Anvil_Hit1_v1_rr1_Mid.wav", -19), 0.5)
put(hits, 19.5, riser(0.5), 0.36)
put(hits, 20, boom(80, 36, 1.8), 0.75)
put(hits, 28.5, riser(1.5), 0.38)
put(hits, 30, boom(60, 27, 3.5), 0.9)
steinway(30.0, "d1", 0.75)
steinway(31.0, "eb2", 0.4)
put(hits, 32, boom(75, 30, 4.0), 1.0)
steinway(32, "d1", 0.9)
pad(pads, 32, 2.2, ["d2", "a2", "f3"], 0.95, 1000, 0.05)
pad(pads, 34, 1.0, ["bb1", "f2", "d3"], 0.75, 900, 0.8, 1.4)
def recorder(bar, note, bars, gain):
    name, base = min((("AltRecorder_SusVib_E4_rr1_Main.wav", "e4"), ("AltRecorder_SusVib_G#4_rr1_Main.wav", "g#4"), ("AltRecorder_SusVib_C5_rr1_Main.wav", "c5"), ("AltRecorder_SusVib_D5_rr1_Main.wav", "d5")), key=lambda s: abs(midi(s[1]) - midi(note)))
    put(keys, bar, pitched(name, midi(note) - midi(base)), gain, 0.1, hold=bars, fade=0.35, attack=0.05)
for b, k, d in ((32.75, "a4", 0.42), (33.25, "g4", 0.42), (33.75, "d4", 0.9), (34.75, "f4", 1.0)):
    recorder(b, k, d, 0.22)
harp(34.25, "d5", 0.3)
harp(35.0, "a4", 0.25, -0.2)

# One room for all of it.
def room(x, seconds, bright):
    n = int(seconds * RATE)
    s = np.arange(n) / RATE
    ir = np.stack([rng.normal(0, 1, n) for _ in (0, 1)], 1) * np.exp(-s * 6.9 / seconds)[:, None]
    ir = highpass(lowpass(ir, bright, 1), 180)
    ir /= np.sqrt((ir**2).sum(0))
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    return np.fft.irfft(np.fft.rfft(x, size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)[: len(x)]

wet = room(pads * 0.35 + keys * 0.55 + hits * 0.25, 3.4, 4200) + room(drive * 0.10 + drums * 0.22, 1.5, 3500)
mix = pads * 0.30 + keys * 0.55 + drive * 0.42 + drums * 0.48 + air * 0.35 + hits * 0.62 + wet * 0.75
fade = swell([(0, 1), (35.0, 1), (35.95, 0), (36, 0)])
mix = highpass(mix, 28) * fade[:, None]
mix = np.tanh(mix * 1.15) / np.tanh(1.15)
mix /= np.abs(mix).max() / 0.89
with wave.open(OUT, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes((np.clip(mix, -1, 1) * 32767).astype("<i2").tobytes())
rms = [20 * np.log10(np.sqrt((mix[b * BAR:(b + 1) * BAR] ** 2).mean()) + 1e-6) for b in range(BARS)]
print("dB a bar:", " ".join(f"{b}:{r:.0f}" for b, r in enumerate(rms)))
for name, b in (("pads", pads), ("keys", keys), ("drive", drive), ("drums", drums), ("air", air), ("hits", hits)):
    print(name, " ".join(f"{20 * np.log10(np.sqrt((b[k * BAR:(k + 1) * BAR] ** 2).mean()) + 1e-6):.0f}" for k in range(BARS)))
