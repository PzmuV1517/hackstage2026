"""Clip rendering: play the song from just before its most impactful moment, cover it with as many cameras
as possible, and cut between them where they overlap. Owner: BE1.

1. Beats + loudness come from the studio track. The impact = the biggest jump in loudness (a drop / chorus hit);
   the clip starts LEAD_BEATS before it, on a beat, and the song then plays continuously for CLIP_S.
2. Only confirmed synced segments are used, so what you see is what was playing at that moment. The window
   prefers moments the cameras cover; a moment nobody filmed is black (rare).
   With recording times, only segments from one real pass through the song are used (see same_pass), so the
   clip follows the show in the order it happened.
3. Where 2+ cameras cover, cut on the beat: a bar per shot, FAST_BEATS in the loudest moments, sweeping between
   neighbouring cameras (left -> center -> right and back). A lone camera just keeps rolling.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from app.pipeline.sync import FPS, HOP, load_audio

CLIP_S = 60.0  # target clip length
LEAD_BEATS = 8  # start 2 bars before the impact
RISE_BEFORE_S, RISE_AFTER_S = 4.0, 2.0  # impact = loudness after minus loudness before
BAR_BEATS = 4  # normal shot: one bar (~1.9 s at 129 BPM)
FAST_BEATS = 2  # shot length in the loudest moments
FAST_LOUD = 0.8  # "loudest" = loudness at the cut >= this share of the window's max
FALLBACK_CUT_S = 2.0  # when no beat is found
MIN_SHOT_S = 0.5  # never cut to a camera that can't hold this long
TIME_TOL_S = 8.0  # phone clocks + capture start: segments of one pass agree on the song's real start within this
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


def same_pass(segments_by_video):
    """Keep the segments of one real pass through the song. Each segment with a recording time implies when the song
    really started (recording time + video position - song position); the biggest group that agrees within
    TIME_TOL_S wins. Drops footage of a repeated chorus later in the show and mis-synced segments.
    Segments without a recording time are kept."""
    timed = [(s["capturedAtS"] + s["videoStartS"] - s["songStartS"], s["durationS"])
             for ss in segments_by_video.values() for s in ss if s.get("capturedAtS") is not None]
    if not timed:
        return segments_by_video
    center = max(timed, key=lambda c: sum(d for t, d in timed if abs(t - c[0]) <= TIME_TOL_S))[0]
    kept = {p: [s for s in ss if s.get("capturedAtS") is None or abs(s["capturedAtS"] + s["videoStartS"] - s["songStartS"] - center) <= TIME_TOL_S]
            for p, ss in segments_by_video.items()}
    return {p: ss for p, ss in kept.items() if ss}


def plan(segments_by_video, beats, loudness):
    """-> (start, end, [(path or None for black, video_start, song_start, duration), ...]) or None."""
    segments_by_video = same_pass(segments_by_video)
    if not segments_by_video:
        return None
    song_s = len(loudness) / FPS
    n = len(loudness)
    cams = {p: {"x": ss[0].get("x") or 0.0,
                "conf": [(s["songStartS"], s["songStartS"] + s["durationS"], s["songStartS"] - s["videoStartS"]) for s in ss]}
            for p, ss in segments_by_video.items()}

    def frames(a, b):
        return slice(max(0, int(np.ceil(a * FPS))), max(0, min(n, int(b * FPS))))
    conf_n = np.zeros(n)
    for c in cams.values():
        for a, b, _ in c["conf"]:
            conf_n[frames(a, b)] += 1
    any_cov = (conf_n > 0).astype(float)

    # 1. impact moment and window
    k = max(1, int(FPS))
    smooth = np.convolve(loudness, np.ones(k) / k, "same") if n else loudness
    smooth = smooth / (smooth.max() or 1)
    grid = beats if len(beats) > LEAD_BEATS else list(np.arange(0, song_s, 0.5))
    best = None
    for i, t in enumerate(grid):
        if i < LEAD_BEATS and len(beats) > LEAD_BEATS:
            continue
        start = grid[i - LEAD_BEATS] if len(beats) > LEAD_BEATS else max(0.0, t - LEAD_BEATS * 0.5)
        end = min(song_s, start + CLIP_S)
        f = int(t * FPS)
        before, after = smooth[max(0, f - int(RISE_BEFORE_S * FPS)):f], smooth[f:f + int(RISE_AFTER_S * FPS)]
        if end - start < 1 or not len(before) or not len(after):
            continue
        rise = after.mean() - before.mean()
        g = frames(start, end)
        score = max(rise, 0) * any_cov[g].mean() ** 2 + 0.01 * any_cov[g].mean() + 0.05 * (conf_n[g] >= 2).mean()
        if not best or score > best[0]:
            best = (score, start, end)
    if not best:
        return None
    _, start, end = best

    # 2. cut points on the beat
    win = smooth[frames(start, end)]
    peak = win.max() if len(win) else 1
    inside = [b for b in beats if start < b < end]
    cuts, i = [], 0
    while i < len(inside):
        i += FAST_BEATS if smooth[min(int(inside[i] * FPS), n - 1)] >= FAST_LOUD * peak else BAR_BEATS
        if i - 1 < len(inside):
            cuts.append(inside[i - 1])
    if not beats:
        cuts = list(np.arange(start + FALLBACK_CUT_S, end, FALLBACK_CUT_S))
    edges = [start] + [c for c in cuts if c - start > 0.3 and end - c > 0.3] + [end]

    # 3. who covers each slot, sweeping between neighbours
    def options(t):
        return [(p, b, off) for p, c in cams.items() for a, b, off in c["conf"] if a <= t + 0.01 and b > t + 0.05]

    shots, last, direction, t = [], None, 1, start
    while t < end - 0.05:
        nxt = next((c for c in edges[1:] if c >= t + MIN_SHOT_S - 1e-9), end)  # skip a cut that would leave a flash shot
        opts = options(t)
        if not opts:  # nobody filmed this moment: black until a camera picks up
            starts = [a for c in cams.values() for a, _, _ in c["conf"] if a > t]
            d = min([nxt] + starts) - t
            shots.append((None, 0.0, t, d))
            t += d
            continue
        opts = [o for o in opts if o[1] - t >= min(MIN_SHOT_S, nxt - t)] or opts  # no flash shots
        others = [o for o in opts if o[0] != last] or opts
        x = lambda p: cams[p]["x"]
        if last is None or last not in cams:
            pick = min(others, key=lambda o: (x(o[0]) * direction, -o[1]))
        else:
            ahead = [o for o in others if (x(o[0]) - x(last)) * direction > 0]
            if not ahead:
                direction = -direction
                ahead = [o for o in others if (x(o[0]) - x(last)) * direction > 0] or others
            pick = min(ahead, key=lambda o: (abs(x(o[0]) - x(last)), -o[1]))
        p, b, off = pick
        d = min(b, nxt) - t
        shots.append((p, t - off, t, d))
        last, t = p, t + d

    merged = []  # a camera that keeps rolling across a cut point is one shot
    for s in shots:
        if merged and merged[-1][0] == s[0] and (s[0] is None or abs(merged[-1][1] + merged[-1][3] - s[1]) < 0.02):
            m = merged.pop()
            s = (m[0], m[1], m[2], m[3] + s[3])
        merged.append(s)
    return start, end, merged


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
            src = ["-ss", f"{vs:.3f}", "-t", f"{d:.3f}", "-i", str(path)] if path else ["-f", "lavfi", "-t", f"{d:.3f}", "-i", f"color=black:s={W}x{H}:r=30"]
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *src, "-an", "-vf", fit,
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

    # 60 s song: quiet until the drop at 30 s, loud after. Beats every 0.5 s.
    loud = np.where(np.arange(int(60 * FPS)) < 30 * FPS, 0.2, 1.0)
    beats = list(np.arange(0, 60, 0.5))
    segs = {"a": [{"songStartS": 20, "videoStartS": 0, "durationS": 20, "x": 0.1, "y": 0.5, "videoDurationS": 20}],
            "b": [{"songStartS": 28, "videoStartS": 3, "durationS": 12, "x": 0.5, "y": 0.5, "videoDurationS": 50}],
            "c": [{"songStartS": 45, "videoStartS": 0, "durationS": 15, "x": 0.9, "y": 0.5, "videoDurationS": 15}]}
    s, e, shots = plan(segs, beats, loud)
    assert abs(s - 26) < 1e-6 and abs(e - 60) < 0.1, (s, e)  # 2 bars (8 beats) before the drop at 30 s, to the end
    assert abs(sum(d for *_, d in shots) - (e - s)) < 1e-6, shots  # the whole window is filled
    offs = {"a": 20, "b": 25, "c": 45}
    assert all(p is None or abs(vs - (t - offs[p])) < 1e-6 for p, vs, t, _ in shots), shots  # video time = song time - offset
    assert all(x[0] != y[0] for x, y in zip(shots, shots[1:])), shots  # merged: no cut to the same camera
    assert all(d >= MIN_SHOT_S - 1e-6 for *_, d in shots[:-1]), shots  # no flash shots
    assert [p for p, _, t, d in shots if t <= 42 < t + d] == [None], shots  # nobody confirmed 40-45: black, no unverified footage
    for p, vs, t, d in shots:  # every shot lies inside a confirmed segment of its camera
        assert p is None or any(x["songStartS"] - 1e-6 <= t and t + d <= x["songStartS"] + x["durationS"] + 1e-6 for x in segs[p]), (p, t, d)
    # recording times: the song started at t=1000 for a and b; c's segment implies t=1060 (a repeated chorus) -> dropped
    timed = {"a": [{"songStartS": 20, "videoStartS": 0, "durationS": 20, "capturedAtS": 1020}],
             "b": [{"songStartS": 28, "videoStartS": 3, "durationS": 12, "capturedAtS": 1025 + 1.5}],  # 1.5 s clock error
             "c": [{"songStartS": 45, "videoStartS": 0, "durationS": 15, "capturedAtS": 1105}],
             "d": [{"songStartS": 50, "videoStartS": 0, "durationS": 5}]}  # no time: kept
    assert sorted(same_pass(timed)) == ["a", "b", "d"], same_pass(timed)
    print("clips self-check OK", round(s, 2), round(e, 2), len(shots), "shots", file=sys.stderr)
