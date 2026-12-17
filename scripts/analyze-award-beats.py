"""Extract repeatable transient markers from the supplied monthly soundtrack.

Optional authoring tool: requires ffmpeg and NumPy, not used by the website.
Prints JSON; it never modifies the audio or application files.
"""
import argparse
import json
import subprocess

import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("track")
args = parser.parse_args()
rate, hop, window = 22050, 220, 1024
raw = subprocess.run(
    ["ffmpeg", "-v", "error", "-i", args.track, "-vn", "-ac", "1",
     "-ar", str(rate), "-f", "f32le", "pipe:1"],
    stdout=subprocess.PIPE, check=True,
).stdout
samples = np.frombuffer(raw, dtype="<f4")
frames = np.lib.stride_tricks.sliding_window_view(samples, window)[::hop]
spectrum = np.abs(np.fft.rfft(frames * np.hanning(window), axis=1))
frequencies = np.fft.rfftfreq(window, 1 / rate)
bass = np.sqrt(np.mean(spectrum[:, (frequencies >= 35) & (frequencies <= 170)] ** 2, axis=1))
bass = np.convolve(bass, [.2, .6, .2], mode="same")
flux = np.maximum(np.diff(np.log1p(spectrum[:, (frequencies >= 35) & (frequencies <= 4000)]), axis=0), 0).mean(axis=1)
flux = np.r_[0, flux]
rise = np.maximum(np.diff(bass, prepend=bass[0]), 0)
score = .7 * rise / (np.percentile(rise, 95) + 1e-8) + .3 * flux / (np.percentile(flux, 95) + 1e-8)
candidates = [i for i in range(3, len(score) - 3)
              if score[i] == max(score[i - 3:i + 4]) and score[i] > .7
              and bass[i] > .15 * np.percentile(bass, 90)]
selected = []
for i in sorted(candidates, key=lambda n: score[n], reverse=True):
    if all(abs(i - j) * hop / rate > .22 for j in selected):
        selected.append(i)
beats = [[12000, 100]]
for i in sorted(selected):
    # Compensate for the short analysis window's rising-edge detection delay.
    at = round(((i * hop + window / 2) / rate - .015) * 1000)
    if at < 12180:
        continue
    strength = int(round(100 * np.clip(.3 + .45 * bass[i] / np.percentile(bass, 95)
                                      + .1 * score[i] / np.percentile(score, 95), .35, 1)))
    beats.append([at, strength])
print(json.dumps({"durationMs": round(len(samples) / rate * 1000), "beats": beats}))
