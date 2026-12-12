"""Clip rendering: the best ~30 s of the song, cutting between the synced cameras on the beat. Owner: BE1.

1. Beats + loudness come from the studio track.
2. Every beat-aligned window of CLIP_S that the cameras cover without gaps is scored by
   loudness (chorus / drop) x how many cameras cover it (more angles to cut between); the best wins.
3. Shots hold a bar (BAR_BEATS) and only cut every FAST_BEATS in the loudest moments, so the edit breathes with the song.
4. Cuts sweep across the crowd like a slow pan: the next camera is the nearest one further along the current
   direction (left -> center -> right), reversing at the end, so consecutive shots are neighbouring angles.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from app.pipeline.sync import FPS, HOP, load_audio

CLIP_S = 30.0  # target clip length (a reel)
BAR_BEATS = 4  # normal shot: one bar (~1.9 s at 129 BPM)
FAST_BEATS = 2  # shot length in the loudest moments
FAST_LOUD = 0.8  # "loudest" = loudness at the cut >= this share of the window's max
FALLBACK_CUT_S = 2.0  # when no beat is found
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
    pos = {p: (ss[0].get("x") or 0.0, ss[0].get("y") or 0.0) for p, ss in segments_by_video.items()}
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

    if beats:
        inside = [b for b in beats if start < b < end]
        win_loud = loud[int(start * FPS):int(end * FPS)].max() or 1
        cuts, i = [], 0
        while i < len(inside):
            fast = loud[min(int(inside[i] * FPS), n - 1)] >= FAST_LOUD * win_loud
            i += FAST_BEATS if fast else BAR_BEATS
            if i - 1 < len(inside):
                cuts.append(inside[i - 1])
    else:
        cuts = list(np.arange(start + FALLBACK_CUT_S, end, FALLBACK_CUT_S))
    edges = [start] + [c for c in cuts if c - start > 0.3 and end - c > 0.3] + [end]

    def x(p):
        return pos[p][0]

    shots, last, direction = [], None, 1
    for t, nxt in zip(edges, edges[1:]):
        while t < nxt - 0.05:
            covering = [s for s in segs if s[0] <= t + 0.01 and s[1] > t + 0.05]
            others = [s for s in covering if s[3] != last] or covering
            if last is None:  # start at the camera on the side we sweep from
                pick = min(others, key=lambda s: (x(s[3]) * direction, -min(s[1], nxt)))
            else:
                ahead = [s for s in others if (x(s[3]) - x(last)) * direction > 0]
                if not ahead:  # end of the row: turn around
                    direction = -direction
                    ahead = [s for s in others if (x(s[3]) - x(last)) * direction > 0] or others
                pick = min(ahead, key=lambda s: (abs(x(s[3]) - x(last)), -min(s[1], nxt)))
            a, b, vs, p = pick
            d = min(b, nxt) - t
            shots.append((p, vs + (t - a), t, d))
            last, t = p, t + d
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
    segs = {"a": [{"songStartS": 0, "videoStartS": 5, "durationS": 60, "x": 0.1, "y": 0.5}],
            "b": [{"songStartS": 35, "videoStartS": 0, "durationS": 25, "x": 0.5, "y": 0.5}],
            "c": [{"songStartS": 35, "videoStartS": 0, "durationS": 25, "x": 0.9, "y": 0.5}],
            "d": [{"songStartS": 35, "videoStartS": 0, "durationS": 25, "x": 0.55, "y": 0.5}]}
    s, e, shots = plan(segs, beats, loud)
    assert 30 <= s <= 35.5 and e - s <= CLIP_S + 1e-6, (s, e)  # the loud, multi-camera part, not the intro
    assert abs(sum(d for *_, d in shots) - (e - s)) < 1e-6  # covers the window exactly
    lens = sorted({round(d, 2) for *_, d in shots})
    assert set(lens) <= {1.0, 2.0} | {round(shots[0][3], 2), round(shots[-1][3], 2)}, lens  # 2 beats in loud parts, a bar elsewhere
    assert all(x[0] != y[0] for x, y in zip(shots, shots[1:]) if x[2] >= 35), shots  # never the same camera twice once several cover
    multi = [p for p, _, t0, _ in shots if t0 >= 35]
    xs = {"a": 0.1, "b": 0.5, "d": 0.55, "c": 0.9}
    assert all(abs(xs[p] - xs[q]) <= 0.4 for p, q in zip(multi, multi[1:])), multi  # neighbours only: never a <-> c across the crowd
    assert set(multi) == set(xs), multi  # the sweep still visits every camera
    a_shot = next(x for x in shots if x[0] == "a")
    assert abs(a_shot[1] - (5 + a_shot[2])) < 1e-6  # video time = videoStart + (song time - songStart)
    print("clips self-check OK", round(s, 2), round(e, 2), len(shots), "shots", file=sys.stderr)
