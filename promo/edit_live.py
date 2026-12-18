"""Cut the live demo: promo intro -> real screen clips with captions -> promo end card.

usage: python promo/edit_live.py   (needs numpy, imageio-ffmpeg; overlays from overlays.cjs)
in:  promo/live/*.mp4 (raw recordings, not committed), promo/out/video.mp4 (promo render), promo/out/ov/*.png
out: promo/out/sterivox_live_demo.mp4
"""
import subprocess
from pathlib import Path

import imageio_ffmpeg
import numpy as np

FF = imageio_ffmpeg.get_ffmpeg_exe()
HERE = Path(__file__).resolve().parent
LIVE, OUT = HERE / "live", HERE / "out"
SEG = OUT / "seg"
SEG.mkdir(parents=True, exist_ok=True)
SR, XF = 48000, 0.3

# browser chrome is the top 150 px of every recording
FULL = "crop=iw:ih-150:0:150,scale=1920:-2,pad=1920:1080:0:(oh-ih)/2:color=0xF4F2EE"
# zoom on the operator camera + status (left window)
ZOOM = "crop=960:540:0:150,scale=1920:1080"

# (name, source, start, end, video filter, overlay, keep audio)
SEGMENTS = [
    ("intro", "promo", 0.0, 18.0, None, None, False),
    ("a", "clip1_start.mp4", 0.5, 14.5, FULL, "a", False),
    ("b1", "clip2-3_action-reading.mp4", 9.6, 25.0, ZOOM, "b1", True),
    ("b2", "clip2-3_action-reading.mp4", 30.6, 45.0, FULL, "b2", True),
    ("c", "clip2-3_action-reading.mp4", 54.2, 72.5, FULL, "c", True),
    ("d", "clip4_report.mp4", 12.3, 38.9, FULL, "d", True),
    ("e", "clip5_sign.mp4", 2.5, 16.5, FULL, "e", False),
    ("outro", "promo", 65.0, 73.0, None, None, False),
]


def run(args):
    subprocess.run([FF, "-y", "-v", "error", *args], check=True)


durs = []
for name, src, a, b, vf, ov, keep in SEGMENTS:
    d = b - a
    out = SEG / f"{name}.mp4"
    srcp = OUT / "video.mp4" if src == "promo" else LIVE / src
    inputs = ["-ss", f"{a}", "-t", f"{d}", "-i", str(srcp)]
    chain = f"[0:v]{vf or 'scale=1920:1080'},fps=30,format=yuv420p[v0]"
    if ov:
        inputs += ["-loop", "1", "-t", f"{d}", "-i", str(OUT / 'ov' / f'{ov}.png')]
        chain += (f";[1:v]format=rgba,fade=in:st=0.5:d=0.35:alpha=1,fade=out:st={d - 0.6:.2f}:d=0.35:alpha=1[o]"
                  f";[v0][o]overlay=0:0:format=auto[v]")
    else:
        chain += ";[v0]null[v]"
    if keep:
        chain += ";[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=1.6[a]"
        amap = "[a]"
    else:
        inputs += ["-f", "lavfi", "-t", f"{d}", "-i", "anullsrc=r=48000:cl=stereo"]
        amap = f"{2 if ov else 1}:a"
    run([*inputs, "-filter_complex", chain, "-map", "[v]", "-map", amap, "-c:v", "libx264", "-crf", "18",
         "-preset", "veryfast", "-c:a", "pcm_s16le", "-t", f"{d}", str(out).replace(".mp4", ".mov")])
    durs.append(d)

# chain crossfades
names = [s[0] for s in SEGMENTS]
inputs, fc, off = [], [], 0.0
for n in names:
    inputs += ["-i", str(SEG / f"{n}.mov")]
prev_v, prev_a = "0:v", "0:a"
for i in range(1, len(names)):
    off += durs[i - 1] - XF
    fc.append(f"[{prev_v}][{i}:v]xfade=transition=fade:duration={XF}:offset={off:.3f}[v{i}]")
    fc.append(f"[{prev_a}][{i}:a]acrossfade=d={XF}[a{i}]")
    prev_v, prev_a = f"v{i}", f"a{i}"
total = sum(durs) - XF * (len(durs) - 1)
run([*inputs, "-filter_complex", ";".join(fc), "-map", f"[{prev_v}]", "-map", f"[{prev_a}]",
     "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le",
     str(OUT / "live_cut.mov")])

# segment start times in the final cut
starts, t = [], 0.0
for d in durs:
    starts.append(t)
    t += d - XF
S = dict(zip(names, starts))
print("timeline:", {k: round(v, 1) for k, v in S.items()}, "total", round(total, 1))

# --- music + sfx bed
def decode(p):
    raw = subprocess.run([FF, "-v", "error", "-i", str(p), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

n = int(total * SR)
voice = decode(OUT / "live_cut.mov")[:n]
if len(voice) < n:
    voice = np.vstack([voice, np.zeros((n - len(voice), 2), np.float32)])
music = decode(HERE / "sounds" / "music_parallel.mp3")
music = music[int(np.argmax(np.abs(music).mean(1) > 0.02)):]
music = np.concatenate([music] * (n // len(music) + 1))[:n]
music *= 10 ** (-20 / 20) / (np.sqrt((music ** 2).mean()) or 1)
# music level: full on intro/outro and silent clips, low under clips with voice
gain = np.full(n, 1.0, np.float32)
for name, _, a, b, _, _, keep in SEGMENTS:
    if keep:
        i, j = int((S[name] + 0.2) * SR), int((S[name] + (b - a) - 0.2) * SR)
        gain[i:j] = 10 ** (-14 / 20)
    elif name in ("a", "e"):
        i, j = int(S[name] * SR), int((S[name] + (b - a)) * SR)
        gain[i:j] = 10 ** (-4 / 20)
k = int(0.4 * SR)
gain = np.convolve(gain, np.ones(k) / k, mode="same")
music *= gain[:, None]
fi, fo = int(0.2 * SR), int(2.0 * SR)
music[:fi] *= np.linspace(0, 1, fi)[:, None]
music[-fo:] *= np.linspace(1, 0, fo)[:, None]

rng = np.random.default_rng(3)
def whoosh(L=0.5):
    t = np.linspace(0, 1, int(L * SR)); x = rng.standard_normal(len(t)); y = np.zeros_like(x)
    c = 0.02 + 0.22 * np.sin(np.pi * t) ** 2
    for q in range(1, len(x)):
        y[q] = y[q - 1] + c[q] * (x[q] - y[q - 1])
    return y * np.sin(np.pi * t) ** 1.5
def pop():
    t = np.arange(int(0.09 * SR)) / SR
    return np.sin(2 * np.pi * np.cumsum(880 * (1 + .6 * np.exp(-t * 60))) / SR) * np.exp(-t * 45)
def alert():
    t = np.arange(int(0.7 * SR)) / SR
    return (np.sin(2 * np.pi * 660 * t) * (t < .22) + np.sin(2 * np.pi * 880 * t) * (t >= .26)) * np.exp(-((t % .26) * 6))
def stamp():
    t = np.arange(int(0.45 * SR)) / SR
    return np.sin(2 * np.pi * (70 + 60 * np.exp(-t * 30)) * t) * np.exp(-t * 9) + rng.standard_normal(len(t)) * np.exp(-t * 70) * .5

fx = np.zeros((n, 2), np.float32)
def put(t, y, db):
    y = y / (np.abs(y).max() or 1) * 10 ** (db / 20); i = int(t * SR); j = min(n, i + len(y))
    fx[i:j] += y[: j - i, None]
for name in names[1:]:
    put(S[name] - 0.3, whoosh(), -18)
for name in ("a", "b1", "b2", "c", "d", "e"):
    put(S[name] + 0.5, pop(), -20)
put(S["b2"] + 3.2, alert(), -16)      # dashboard turns red
put(S["e"] + 11.4, stamp(), -10)      # Approve confirmed

mix = voice + music + fx
mix = np.tanh(mix * 1.1) / 1.1
mix = mix / (np.abs(mix).max() or 1) * 0.89
pcm = (mix * 32767).astype("<i2").tobytes()
wav = OUT / "live_audio.wav"
subprocess.run([FF, "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), str(wav)], input=pcm, check=True)
final = OUT / "sterivox_live_demo.mp4"
run(["-i", str(OUT / "live_cut.mov"), "-i", str(wav), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-crf", "20",
     "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
     str(final)])
print("wrote", final, round(final.stat().st_size / 1e6, 1), "MB")
