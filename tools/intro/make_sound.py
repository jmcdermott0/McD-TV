#!/usr/bin/env python3
"""Renders the sound of the Jarvis logo (app/src/main/res/raw/logo_sound.ogg): one soft, low chord, 2 s, no samples.

  python3 tools/intro/make_sound.py        (needs numpy and ffmpeg)
"""
import pathlib
import subprocess

import numpy as np

RATE = 48_000
LENGTH = 2.0
OUT = pathlib.Path(__file__).resolve().parents[2] / "app/src/main/res/raw/logo_sound.ogg"

t = np.arange(int(RATE * LENGTH)) / RATE
# D, A, D, F sharp: each note enters a little after the one below it.
notes = [(73.42, 0.00, 0.55), (110.00, 0.03, 0.40), (146.83, 0.10, 0.34), (220.00, 0.20, 0.16), (369.99, 0.28, 0.07)]
left = np.zeros_like(t)
right = np.zeros_like(t)
for freq, start, level in notes:
    at = np.clip(t - start, 0, None)
    rise = 1 - np.exp(-at / 0.045)
    fall = np.exp(-at / 0.55)
    for side, detune in ((left, 0.9988), (right, 1.0012)):
        wave = sum(np.sin(2 * np.pi * freq * detune * k * at) * 0.32 ** (k - 1) for k in (1, 2, 3))
        side += level * rise * fall * wave
end = np.clip((LENGTH - t) / 0.35, 0, 1) ** 1.5
pcm = np.stack([left * end, right * end], axis=1)
pcm = pcm / np.abs(pcm).max() * 0.42  # quiet: about 7.5 dB under full scale
subprocess.run(
    ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-c:a", "libvorbis", "-q:a", "5", str(OUT)],
    input=(pcm * 32767).astype("<i2").tobytes(), check=True,
)
print(OUT, OUT.stat().st_size, "bytes")
