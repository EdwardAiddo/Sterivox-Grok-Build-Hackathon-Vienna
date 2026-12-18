"""Mix music + synthesised SFX under the rendered promo video.

usage: python promo/mix.py [music_file]
needs: numpy, imageio-ffmpeg (pip install numpy imageio-ffmpeg)
in:  promo/out/video.mp4, promo/out/video.cues.json
out: promo/out/sterivox_promo.mp4  (H.264 + AAC, loudness -14 LUFS)
"""
import json
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np

SR = 48000
HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
FF = imageio_ffmpeg.get_ffmpeg_exe()
music_file = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "sounds" / "music_uplifting.mp3"

meta = json.loads((OUT / "video.cues.json").read_text())
dur = float(meta["duration"])
n = int(dur * SR)


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run([FF, "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def db(x: float) -> float:
    return 10 ** (x / 20)


# --- music: skip leading silence, fit to video, -22 dBFS RMS, fades
music = decode(music_file)
level = np.abs(music).mean(axis=1)
start = int(np.argmax(level > 0.02))
music = music[start:]
if len(music) < n:
    music = np.concatenate([music] * (n // len(music) + 1))
music = music[:n]
rms = np.sqrt((music ** 2).mean()) or 1
music *= db(-22) / rms
fade_in, fade_out = int(0.15 * SR), int(1.6 * SR)
music[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
music[-fade_out:] *= np.linspace(1, 0, fade_out)[:, None]

# --- synthesised SFX (no samples needed)
rng = np.random.default_rng(7)


def whoosh(length=0.55):
    t = np.linspace(0, 1, int(length * SR))
    noise = rng.standard_normal(len(t))
    # moving one-pole low-pass: cutoff sweeps up then down
    cut = 0.02 + 0.25 * np.sin(np.pi * t) ** 2
    y = np.zeros_like(noise)
    for i in range(1, len(noise)):
        y[i] = y[i - 1] + cut[i] * (noise[i] - y[i - 1])
    env = np.sin(np.pi * t) ** 1.5
    return y * env


def pop(length=0.09, f0=880):
    t = np.arange(int(length * SR)) / SR
    f = f0 * (1 + 0.6 * np.exp(-t * 60))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 45)


def click():
    t = np.arange(int(0.03 * SR)) / SR
    return rng.standard_normal(len(t)) * np.exp(-t * 400) * 0.6 + np.sin(2 * np.pi * 2400 * t) * np.exp(-t * 300)


def stamp():
    t = np.arange(int(0.45 * SR)) / SR
    body = np.sin(2 * np.pi * (70 + 60 * np.exp(-t * 30)) * t) * np.exp(-t * 9)
    hit = rng.standard_normal(len(t)) * np.exp(-t * 70) * 0.5
    return body + hit


SFX = {"whoosh": whoosh, "pop": pop, "click": click, "stamp": stamp}
fx = np.zeros((n, 2), dtype=np.float32)
duck = np.ones(n, dtype=np.float32)
for c in meta["cues"]:
    s = SFX.get(c["s"])
    if not s:
        continue
    y = s()
    y = y / (np.abs(y).max() or 1) * db(-6 + c["db"])
    i = int(max(0, c["t"]) * SR)
    j = min(n, i + len(y))
    fx[i:j] += y[: j - i, None]
    if c["s"] == "stamp":
        k = min(n, i + int(0.6 * SR))
        duck[i:k] = np.minimum(duck[i:k], db(-4))

duck = np.convolve(duck, np.ones(2400) / 2400, mode="same")  # smooth the dip
mix = music * duck[:, None] + fx
mix = np.tanh(mix * 1.2) / 1.2
mix = mix / (np.abs(mix).max() or 1) * 0.89

wav = OUT / "audio.wav"
pcm = (mix * 32767).astype("<i2").tobytes()
subprocess.run([FF, "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), str(wav)], input=pcm, check=True)
subprocess.run([FF, "-y", "-v", "error", "-i", str(OUT / "video.mp4"), "-i", str(wav), "-map", "0:v", "-map", "1:a",
                "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart",
                str(OUT / "sterivox_promo.mp4")], check=True)
print("wrote", OUT / "sterivox_promo.mp4", round((OUT / "sterivox_promo.mp4").stat().st_size / 1e6, 1), "MB")
