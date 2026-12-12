"""Clip rendering: the best ~30 s of the song, cutting between the synced cameras on the beat. Owner: BE1.

1. Beats + loudness come from the studio track.
2. Every beat-aligned window of CLIP_S that the cameras cover without gaps is scored by
   loudness (chorus / drop) x how many cameras cover it (more angles to cut between); the best wins.
3. Cuts land every CUT_BEATS beats, rotating through the cameras (least used first, never the same twice in a row).
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from app.pipeline.sync import FPS, HOP, load_audio

CLIP_S = 30.0  # target clip length (a reel)
CUT_BEATS = 2  # cut every 2 beats (~1 s at 120 BPM)
FALLBACK_CUT_S = 1.0  # when no beat is found
W, H = 720, 1280  # portrait, like the phones that filmed it


def beats_and_loudness(audio):
    """-> (beat times in s, loudness per sync frame). Tempo from the onset autocorrelation (70-180 BPM), each
    predicted beat snapped to the nearest onset peak so the grid follows small tempo drift."""
    n = 2048
    if len(audio) < n * 4:
        return [], np.zeros(0)
    frames = np.lib.stride_tricks.sliding_window_view(audio, n)[::HOP] * np.hanning(n)
    mag = np.log1p(np.abs(np.fft.rfft(frames, axis=1)))
    loud = np.sqrt((frames ** 2).mean(axis=1))
    onset = np.maximum(np.diff(mag, axis=0), 0).sum(axis=1)
    onset = np.concatenate([[0], onset - onset.mean()])
    ac = np.correlate(onset, onset, "full")[len(onset) - 1:]
    lo, hi = int(FPS * 60 / 180), int(FPS * 60 / 70)
    k = lo + int(np.argmax(ac[lo:hi + 1]))
    if 0 < k < len(ac) - 1:  # parabolic interpolation: sub-frame period, no drift over 30 s
        y0, y1, y2 = ac[k - 1], ac[k], ac[k + 1]
        k = k + 0.5 * (y0 - y2) / ((y0 - 2 * y1 + y2) or 1)
    phase = max(range(int(k)), key=lambda p: onset[np.round(np.arange(p, len(onset) - 0.5, k)).astype(int)].sum())
    beats, snap = [], max(1, int(k * 0.15))
    for b in np.arange(phase, len(onset), k):
        b = int(round(b))
        lo_, hi_ = max(0, b - snap), min(len(onset), b + snap + 1)
        beats.append((lo_ + int(np.argmax(onset[lo_:hi_]))) / FPS)
    return beats, loud


def plan(segments_by_video, beats, loudness):
    """-> (start, end, [(path, video_start, song_start, duration), ...]) or None."""
    segs = [(s["songStartS"], s["songStartS"] + s["durationS"], s["videoStartS"], p)
            for p, ss in segments_by_video.items() for s in ss]
    if not segs:
        return None
    n = int(max(b for _, b, _, _ in segs) * FPS) + 1
    cams = np.zeros(n)
    for a, b, _, _ in segs:
        cams[int(np.ceil(a * FPS)):int(b * FPS)] += 1
    loud = np.zeros(n)
    loud[:min(n, len(loudness))] = loudness[:n]
    loud = loud / (loud.max() or 1)

    # candidate windows: start on a beat (or a segment start), stay inside one gap-free covered run
    starts = sorted({round(t, 3) for t in beats if t * FPS < n} | {a for a, _, _, _ in segs})
    best = None
    for t in starts:
        f = int(np.ceil(t * FPS))
        if f >= n or cams[f] == 0:
            continue
        run_end = f + int(np.argmin(np.append(cams[f:], 0) > 0))  # first uncovered frame
        end = min(t + CLIP_S, run_end / FPS)
        if end - t < 1:
            continue
        g = slice(f, int(end * FPS))
        score = loud[g].mean() * np.minimum(cams[g], 3).mean() * min(1.0, (end - t) / CLIP_S)
        if not best or score > best[0]:
            best = (score, t, end)
    if not best:
        return None
    _, start, end = best

    cuts = [b for b in beats if start < b < end][CUT_BEATS - 1::CUT_BEATS] if beats else list(np.arange(start + FALLBACK_CUT_S, end, FALLBACK_CUT_S))
    edges = [start] + [c for c in cuts if c - start > 0.3 and end - c > 0.3] + [end]
    shots, used, last = [], {}, None
    for t, nxt in zip(edges, edges[1:]):
        while t < nxt - 0.05:
            covering = [s for s in segs if s[0] <= t + 0.01 and s[1] > t + 0.05]
            # never the same camera twice in a row if avoidable, then the least used, then the one covering the whole slot
            a, b, vs, p = min(covering, key=lambda s: (s[3] == last and len({c[3] for c in covering}) > 1, used.get(s[3], 0), -min(s[1], nxt)))
            d = min(b, nxt) - t
            shots.append((p, vs + (t - a), t, d))
            used[p], last, t = used.get(p, 0) + 1, p, t + d
    return start, end, shots


def render_clip(song_play, segments_by_video, out_path):
    """song_play: SongPlay dict with "audioPath"; segments_by_video: {local_video_path: [segment, ...]}.
    Writes the mp4 to out_path. Each shot is encoded on its own (memory stays flat),
    then the shots are joined without re-encoding and the studio audio is laid over them."""
    beats, loud = beats_and_loudness(load_audio(song_play["audioPath"]))
    p = plan(segments_by_video, beats, loud)
    if not p:
        raise ValueError("no synced segments")
    start, end, shots = p
    fit = f"scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1"
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for i, (path, vs, _, d) in enumerate(shots):
            f = Path(tmp) / f"{i:04d}.mp4"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{vs:.3f}", "-t", f"{d:.3f}", "-i", str(path), "-an", "-vf", fit,
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", str(f)], check=True)
            files.append(f)
        (Path(tmp) / "list.txt").write_text("".join(f"file '{f}'\n" for f in files))
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(Path(tmp) / "list.txt"),
                        "-ss", f"{start:.3f}", "-t", f"{end - start:.3f}", "-i", str(song_play["audioPath"]),
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest",
                        "-movflags", "+faststart", str(out_path)], check=True)


if __name__ == "__main__":  # self-check: python3 -m app.pipeline.clips (from backend/)
    from app.pipeline.sync import SR
    # 120 BPM click track: beats every 0.5 s
    t = np.arange(SR * 40) / SR
    click = (np.sin(2 * np.pi * 1000 * t) * (np.mod(t, 0.5) < 0.03)).astype(np.float32)
    beats, _ = beats_and_loudness(click)
    gaps = np.diff(beats)
    assert abs(np.median(gaps) - 0.5) < 0.03, np.median(gaps)

    # 60 s song, quiet first half, loud second half; cameras: a covers 0-60, b and c cover 35-60
    loud = np.where(np.arange(int(60 * FPS)) < 30 * FPS, 0.2, 1.0)
    beats = list(np.arange(0, 60, 0.5))
    segs = {"a": [{"songStartS": 0, "videoStartS": 5, "durationS": 60}],
            "b": [{"songStartS": 35, "videoStartS": 0, "durationS": 25}],
            "c": [{"songStartS": 35, "videoStartS": 0, "durationS": 25}]}
    s, e, shots = plan(segs, beats, loud)
    assert 30 <= s <= 35.5 and e - s <= CLIP_S + 1e-6, (s, e)  # the loud, multi-camera part, not the intro
    assert abs(sum(d for *_, d in shots) - (e - s)) < 1e-6  # covers the window exactly
    assert max(d for *_, d in shots) <= 1.0 + 1e-6, shots  # aggressive cuts: 2 beats = 1 s
    assert all(x[0] != y[0] for x, y in zip(shots, shots[1:]) if x[2] >= 35), shots  # never the same camera twice once 3 cover
    a_shot = next(x for x in shots if x[0] == "a")
    assert abs(a_shot[1] - (5 + a_shot[2])) < 1e-6  # video time = videoStart + (song time - songStart)
    print("clips self-check OK", round(s, 2), round(e, 2), len(shots), "shots", file=sys.stderr)
