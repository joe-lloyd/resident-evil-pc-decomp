"""Cut the trailer: turn cut.json into the pictures, the sound and one ffmpeg job.

  python3 cut.py <work dir> <fonts dir> <kit dir> <game sounds dir>

<work dir> holds films/ (what film.ts and scenes.ts brought back, with their
logs) and score.wav (score.py). <kit dir> is the press kit's, for the clean key
art. <game sounds dir> is a copy of the player's own USA/sound and REB/sound.
It leaves <work dir>/job: run job/render.sh there with ffmpeg's folder on the
PATH, on a machine for heavy work, and job/trailer.mp4 is the film.

The mod's own effects are laid back under each shot from the frame log: the
game says which sound it played on which frame, so a step, a cry and a shot
land where they did in play. The pictures and sounds are the game's: do not
commit them. Needs numpy, Pillow, and ffmpeg on the PATH.
"""
import json
import os
import shlex
import shutil
import subprocess
import sys
import wave

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WORK, FONTS, KIT, SOUNDS = sys.argv[1:5]
sys.path.insert(0, os.path.dirname(HERE))
sys.argv = ["compose.py", "", FONTS, KIT]
import compose  # noqa: E402

CUT = json.load(open(os.path.join(HERE, "cut.json")))
FPS, BAR, RATE = 30, 50, 48000
GOP = 30  # a key frame a second (harness/lab/re1-film.mjs)
W, H = 2560, 1440
SHOTS = CUT["shots"]
END = CUT["bars"] * BAR
JOB = os.path.join(WORK, "job")
shutil.rmtree(JOB, ignore_errors=True)
os.makedirs(os.path.join(JOB, "clips"))


def frame(bar):
    at = bar * BAR
    if abs(at - round(at)) > 1e-6:
        raise SystemExit(f"bar {bar} is not a whole frame")
    return round(at)


def spans():
    starts = [frame(s["at"]) for s in SHOTS] + [END]
    return [(s, a, b - a) for s, a, b in zip(SHOTS, starts, starts[1:])]


# --- Pictures ---------------------------------------------------------------

def card(lines, size, path):
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    drawn = [compose.line(t, size, track=3) for t in lines]
    y = (H - sum(d.size[1] for d in drawn) - 58 * (len(drawn) - 1)) // 2
    for d in drawn:
        im.alpha_composite(d, ((W - d.size[0]) // 2, y))
        y += d.size[1] + 58
    im.save(path)


def clip(i, film, first, n):
    """Copy the seconds a shot needs out of its film; returns where the shot starts in the copy."""
    key = first // GOP * GOP
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{key / FPS:.4f}", "-i", os.path.join(WORK, "films", film + ".mp4"),
                    "-t", f"{(first - key + n + GOP) / FPS:.4f}", "-c", "copy", os.path.join(JOB, "clips", f"{i:02d}.mp4")], check=True)
    return first - key


def end_cards():
    key = compose.shade_left(Image.open(os.path.join(KIT, "keyart-clean-2560x1440.png")).convert("RGB"), .62, .62)
    key.save(os.path.join(JOB, "key.png"))
    name = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    t = compose.stacked(1220)
    name.alpha_composite(t, (140, 330))
    name.save(os.path.join(JOB, "name.png"))
    y = 330 + t.size[1] + 96
    tag = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = compose.line("Billy is gone.", 72)
    tag.alpha_composite(d, (146, y))
    tag.save(os.path.join(JOB, "tag.png"))
    small = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    y = 1262
    for text in CUT["small"]:
        d = compose.line(text, 38, col=(206, 203, 196))
        small.alpha_composite(d, (146, y))
        y += 56
    small.save(os.path.join(JOB, "small.png"))


def thumbnail():
    """YouTube's picture, the name big enough for a phone's list."""
    key = compose.shade_left(Image.open(os.path.join(KIT, "keyart-clean-2560x1440.png")).convert("RGB"), .70, .70)
    t = compose.stacked(1420)
    key = compose.lay(key, t, 110, (H - t.size[1]) // 2 - 60)
    key.save(os.path.join(JOB, "thumbnail.jpg"), quality=92)


end_cards()
thumbnail()
encode = "-an -r 30 -threads 4 -c:v libx264 -preset fast -crf 10 -pix_fmt yuv420p"
script = ["#!/bin/sh", "set -e", 'cd "$(dirname "$0")"', "rm -f seg-*.mp4 list.txt"]
films = set()
for i, (s, at, n) in enumerate(spans()):
    out = f"seg-{i:02d}.mp4"
    secs = n / FPS
    if "film" in s:
        films.add(s["film"])
        start = clip(i, s["film"], s["from"], n)
        y = s.get("y", 240)
        chain = []
        z = s.get("zoom")
        if z:
            cw, ch, cx, cy = z
            chain += [f"crop={cw}:{ch}:{cx}:{cy}", f"scale={W}:{H}:flags=lanczos"]
        else:
            chain += [f"crop={W}:{H}:0:{y}"]
        lift = s.get("lift", 1.2)
        chain.append(f"eq=contrast=1.05:saturation=1.12:gamma={lift}")
        chain.append("vignette=PI/7")
        if "fade" in s:
            a, b = s["fade"]
            if a:
                chain.append(f"fade=t=in:s=0:n={a}")
            if b:
                chain.append(f"fade=t=out:s={n - b}:n={b}")
        if s.get("flash"):
            chain.append("fade=t=in:s=0:n=3:c=white")
        chain.append("format=yuv420p")
        script.append(f"ffmpeg -v error -y -threads 2 -ss {max(0, start - 0.5) / FPS:.4f} -i clips/{i:02d}.mp4 -vf {shlex.quote(','.join(chain))} -frames:v {n} {encode} {out}")
    elif "card" in s:
        card(s["card"], 104 if n > 40 else 168, os.path.join(JOB, f"card-{i:02d}.png"))
        a, b = (7, 6) if n > 40 else (2, 2)
        script.append(f"ffmpeg -v error -y -filter_complex_threads 2 -f lavfi -i color=black:s={W}x{H}:r=30 -loop 1 -framerate 30 -i card-{i:02d}.png -filter_complex "
                      f"\"[1]format=rgba,fade=t=in:s=0:n={a}:alpha=1,fade=t=out:s={n - b}:n={b}:alpha=1[c];[0][c]overlay=format=auto\" -frames:v {n} {encode} {out}")
    elif s.get("title"):
        script.append(
            f"ffmpeg -v error -y -filter_complex_threads 2 -loop 1 -framerate 30 -i key.png -loop 1 -framerate 30 -i name.png -loop 1 -framerate 30 -i tag.png -loop 1 -framerate 30 -i small.png -filter_complex "
            f"\"[0]scale=5120:-1:flags=bicubic,zoompan=z='1+0.05*on/{n}':x='(iw-iw/zoom)*0.62':y='(ih-ih/zoom)*0.45':d=1:s={W}x{H}:fps=30[k];"
            f"[1]format=rgba,fade=t=in:s=0:n=5:alpha=1[a];[2]format=rgba,fade=t=in:s=62:n=22:alpha=1[b];[3]format=rgba,fade=t=in:s=100:n=15:alpha=1[c];"
            f"[k][a]overlay=format=auto[x];[x][b]overlay=format=auto[y];[y][c]overlay=format=auto,fade=t=in:s=0:n=4:c=white,fade=t=out:s={n - 26}:n=24\" -frames:v {n} {encode} {out}")
    else:
        script.append(f"ffmpeg -v error -y -filter_complex_threads 2 -f lavfi -i color=black:s={W}x{H}:r=30 -frames:v {n} {encode} {out}")
    script.append(f"echo made {out}")
    script.append(f"echo \"file '{out}'\" >> list.txt")
script += [
    "ffmpeg -v error -y -threads 2 -f concat -safe 0 -i list.txt -i mix.wav -map 0:v -map 1:a -threads 4 -c:v libx264 -preset medium -crf 12 -profile:v high -pix_fmt yuv420p "
    "-color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:a aac -b:a 320k -movflags +faststart -shortest trailer.mp4",
    "ffmpeg -v error -y -threads 2 -i trailer.mp4 -vf scale=1920:1080:flags=lanczos -threads 4 -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a copy -movflags +faststart trailer-1080p.mp4",
]
open(os.path.join(JOB, "render.sh"), "w").write("\n".join(script) + "\n")

# --- Sound ------------------------------------------------------------------

WAVS = {}
for folder, _, names in os.walk(SOUNDS):
    for n in names:
        if n.lower().endswith(".wav"):
            WAVS[n.lower()[:-4]] = os.path.join(folder, n)


def effect(name):
    with wave.open(WAVS[name.lower()]) as w:
        ch, width, rate, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    a = (np.frombuffer(raw, "<i2") / 32768) if width == 2 else (np.frombuffer(raw, np.uint8) / 128.0 - 1)
    a = a.reshape(-1, ch).mean(1)
    return np.interp(np.arange(0, len(a) - 1, rate / RATE), np.arange(len(a)), a)


def logs():
    """Each film's frames in the game's own count: name -> (first frame, states)."""
    found = {}
    for f in sorted(os.listdir(os.path.join(WORK, "films"))):
        if not f.endswith(".jsonl"):
            continue
        name, first, states, pending = None, None, [], None
        for line in open(os.path.join(WORK, "films", f)):
            o = json.loads(line)
            if o.get("ack") == "film" and o["ok"]:
                if first is None:
                    first, states = o["f"], []
            elif "end" in o:
                if first is not None:
                    found[o["end"]] = (first, states)
                first = None
            elif "snd" in o and first is not None:
                states.append(o)
    return found


def heard(name, start, n):
    """(frame in the shot, wav, kind) for what the game played in those frames."""
    first, states = LOGS[name]
    out, last = [], None
    for s in states:
        k = s["f"] - first - start
        snd = s["snd"]
        if last is not None and 0 <= k < n:
            p = last["snd"]
            out += [(k, snd["step"], "step")] * min(1, snd["steps"] - p["steps"]) if snd["step"] else []
            for count, list_, kind in (("sfx", "recent", "room"), ("slot", "slots", "cry")):
                more = min(8, snd[count] - p[count])
                out += [(k, w, kind) for w in snd[list_][len(snd[list_]) - more:]] if more > 0 else []
            for (i, q), (j, r) in zip(last["it"], s["it"]):
                if i == j == 2 and r == q - 1:
                    out.append((k, "gun01", "gun"))
        last = s
    return out


LOGS = logs()
score = np.frombuffer(wave.open(os.path.join(WORK, "score.wav")).readframes(1 << 30), "<i2").reshape(-1, 2) / 32768
total = END * RATE // FPS
fx = np.zeros((total + RATE * 4, 2))
LOUDNESS = 1.35  # comes to about -14 LUFS, where YouTube stops turning a film down
LEVEL = {"step": 0.20, "room": 0.42, "cry": 0.42, "gun": 0.62}
duck = np.ones(total)


def lay(at, sound, gain, limit=None):
    a = int(at * RATE / FPS)
    s = sound if limit is None else sound[:limit].copy()
    if limit is not None and len(s) == limit:
        f = min(len(s), 2400)
        s[-f:] *= np.linspace(1, 0, f)
    fx[a:a + len(s)] += s[: len(fx) - a, None] * gain
    return a


for s, at, n in spans():
    if "film" in s and s["film"] in LOGS and not s.get("mute"):
        left = lambda k: int((n - k + s.get("ring", 8)) * RATE / FPS)
        for k, name, kind in heard(s["film"], s["from"], n):
            if name.lower() not in WAVS:
                print("no wav for", name)
                continue
            print(f"  {(at + k) / FPS:5.2f} s  {name}")
            lay(at + k, effect(name), LEVEL[kind] * s.get("loud", 1.0), left(k))
    for name, k, gain in s.get("add", []):
        lay(at + k, effect(name), gain)

env = np.sqrt(np.convolve((fx[:total] ** 2).mean(1), np.ones(4800) / 4800, "same"))
duck = 1 - 0.30 * np.clip(env / 0.12, 0, 1)
mix = score[:total] * duck[:, None] * 0.92 + fx[:total]
mix = np.clip(np.tanh(mix * 0.78) * LOUDNESS, -0.9, 0.9)
with wave.open(os.path.join(JOB, "mix.wav"), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print(len(SHOTS), "shots,", END, "frames;", "films:", ", ".join(sorted(films)))
