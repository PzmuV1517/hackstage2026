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
4. Sometimes the sound cuts to the camera's own audio (live mix + crowd) for one bar, starting on a bar line at the
   biggest hits, preferably on the beat the picture cuts to that camera (picture and sound switch together). Only sound that
   clearly matches the song and isn't distorted. Built as an effect so it's unmistakable (the PA plays the studio
   track, so a plain swap sounds the same): the studio muffles on the beat before, then a hard cut to the raw stage
   sound +6 dB, eased back out to the studio track.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from app.pipeline.sync import FPS, HOP, chroma, load_audio

CLIP_S = 60.0  # target clip length
LEAD_BEATS = 8  # start 2 bars before the impact
RISE_BEFORE_S, RISE_AFTER_S = 4.0, 2.0  # impact = loudness after minus loudness before
BAR_BEATS = 4  # normal shot: one bar (~1.9 s at 129 BPM)
FAST_BEATS = 2  # shot length in the loudest moments
FAST_LOUD = 0.8  # "loudest" = loudness at the cut >= this share of the window's max
FALLBACK_CUT_S = 2.0  # when no beat is found
MIN_SHOT_S = 0.5  # never cut to a camera that can't hold this long
LIVE_MIN = 0.6  # clarity: chroma similarity of the camera's sound with the studio track (live phone audio peaks ~0.6-0.8)
LIVE_MAX_CLIPPED = 0.002  # share of clipped samples above which the camera's sound counts as distorted
LIVE_SHARE = 0.30  # at most this much of the clip uses live sound
LIVE_BEATS = 8  # a live moment lasts two bars
MAX_SHORT = 3  # live moments cut short (camera or shot ends before LIVE_BEATS): at most this many per clip
LIVE_IN_S, LIVE_OUT_S = 0.01, 0.15  # punch in to the real stage, ease back out to the studio track
LIVE_GAIN = 2.0  # +6 dB over the studio level, soft-limited: the real stage hits harder
PRE_S = 0.45  # muffle the studio track this long before the hit (about a beat)
PRE_CUTOFF_HZ = 400  # ...down to this (heard from outside the venue)
CUT_BONUS = 0.05  # impact bonus when the picture cuts to that camera on the same beat
AR = 44100  # output audio rate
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


def pcm(path, ss, dur):
    """Stereo float audio at AR."""
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{ss:.3f}", "-t", f"{dur:.3f}", "-i", str(path), "-vn",
                          "-ac", "2", "-ar", str(AR), "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


def clarity(cam, song, vs, t, d):
    """Chroma similarity of the camera's sound with the studio track over the shot."""
    a, k, n = int(vs * FPS), int(t * FPS), int(d * FPS)
    x, y = cam[a:a + n], song[k:k + n]
    m = min(len(x), len(y))
    ok = x[:m].any(1) & y[:m].any(1)
    return float((x[:m][ok] * y[:m][ok]).sum(1).mean()) if ok.any() else 0.0


def pick_live(cands, clip_s):
    """cands: [(t, duration, clarity, clipped share, impact, path, video start, short)] live pieces starting on bar
    lines. -> the pieces that use live sound: clear and undistorted, biggest impact first, not overlapping, up to
    LIVE_SHARE of the clip, at most MAX_SHORT of them cut short."""
    picked, total, shorts = [], 0.0, 0
    for c in sorted(cands, key=lambda c: -c[4]):
        t, d, clear, clipped = c[:4]
        short = len(c) > 7 and c[7]
        if (clear >= LIVE_MIN and clipped <= LIVE_MAX_CLIPPED and total + d <= LIVE_SHARE * clip_s
                and (not short or shorts < MAX_SHORT) and all(t + d <= p[0] or p[0] + p[1] <= t for p in picked)):
            picked.append(c)
            total += d
            shorts += short
    return sorted(picked)


def muffle(x):
    """Low-pass sweep: the chunk fades from full range to PRE_CUTOFF_HZ, so the hit lands harder."""
    if len(x) < 64:
        return x
    spec = np.fft.rfft(x, axis=0)
    spec[np.fft.rfftfreq(len(x), 1 / AR) > PRE_CUTOFF_HZ] = 0
    dull = np.fft.irfft(spec, n=len(x), axis=0).astype(np.float32)
    ramp = np.linspace(0, 1, len(x), dtype=np.float32)[:, None]
    return x * (1 - ramp) + dull * ramp


def mix(studio, lives, start):
    """studio: stereo pcm of the clip window; lives: [(t, pcm)] camera sound placed at song time t.
    Each live piece is level-matched to the studio under it (+LIVE_GAIN), punched in and eased out."""
    out, fi, fo = studio.copy(), int(LIVE_IN_S * AR), int(LIVE_OUT_S * AR)
    for t, live in lives:
        a = int((t - start) * AR)
        n = min(len(live), len(out) - a)
        if n <= fi + fo:
            continue
        under = out[a:a + n].copy()
        p0 = max(0, a - int(PRE_S * AR))
        out[p0:a] = muffle(out[p0:a])
        gain = LIVE_GAIN * np.clip(np.sqrt((under ** 2).mean() / max((live[:n] ** 2).mean(), 1e-9)), 0.25, 8.0)
        w = np.ones(n, np.float32)
        w[:fi], w[-fo:] = np.linspace(0, 1, fi), np.linspace(1, 0, fo)
        out[a:a + n] = under * (1 - w[:, None]) + np.tanh(live[:n] * gain) * w[:, None]
    return out


SIZES = {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (1080, 1080)}


def resolve_shots(shots, rows, song_duration):
    """Translate requested song times to trusted source offsets, preserving repeats and order."""
    if sum(s.durationS for s in shots) > 120.000001:
        raise ValueError("Keep the montage within two minutes.")
    resolved = []
    for shot in shots:
        for r in rows:
            offset = shot.songStartS - r["song_start_s"]
            start = r["video_start_s"] + offset
            if (r["id"] == shot.videoId and offset >= -1e-6 and start >= -1e-6
                    and offset + shot.durationS <= r["duration_s"] + 1e-6
                    and shot.songStartS + shot.durationS <= song_duration + 1e-6
                    and (r["source_duration"] is None or start + shot.durationS <= r["source_duration"] + 1e-6)):
                resolved.append(dict(r, video_start_s=max(0, start), song_start_s=shot.songStartS, duration_s=shot.durationS))
                break
        else:
            raise ValueError("An angle does not cover the selected range. Refresh the song and adjust the cut.")
    return resolved


def probe(path, kind):
    result = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", kind, "-show_streams", "-of", "json", path])
    return json.loads(result)["streams"][0]


def original_size(stream):
    w, h = stream["width"], stream["height"]
    rotation = next((s["rotation"] for s in stream.get("side_data_list", []) if "rotation" in s),
                    stream.get("tags", {}).get("rotate", 0))
    if int(rotation) % 180:
        w, h = h, w
    scale = min(1, 1280 / max(w, h))
    return (max(2, round(w * scale / 2) * 2), max(2, round(h * scale / 2) * 2))


def render_edit(song_play, shots, out_path, *, credits, aspect, watermark):
    """Render the ordered, trimmed shots with the studio master."""
    # Confirm actual media bounds before publishing a custom render, including older uploads
    # with no stored duration. Allow one frame of container timestamp rounding.
    sources = {path: probe(path, "v:0") for path in dict.fromkeys(s[0] for s in shots)}
    master = probe(song_play["audioPath"], "a:0")
    for path, vs, start, duration in shots:
        for stream, end in ((sources[path], vs + duration), (master, start + duration)):
            if stream.get("duration") and end > float(stream["duration"]) + 1 / 30:
                raise ValueError("Selected range exceeds recording duration")
    width, height = original_size(sources[shots[0][0]]) if aspect == "original" else SIZES[aspect]
    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    audio = []
    for path, vs, start, duration in shots:
        cmd += ["-threads", "2", "-ss", f"{vs:.6f}", "-t", f"{duration:.6f}", "-i", str(path)]
        # Keep a single continuous audio interval across simple camera changes.
        if audio and abs(audio[-1][1] - start) < 0.001:
            audio[-1][1] = start + duration
        else:
            audio.append([start, start + duration])
    cmd += ["-i", str(song_play["audioPath"])]
    fit = (f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
           f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1,setpts=PTS-STARTPTS")
    # Round cumulative boundaries so fractional frames don't build up at each cut.
    filters = []
    elapsed, frames = 0.0, 0
    for i, (_, _, _, duration) in enumerate(shots):
        elapsed += duration
        boundary = round(elapsed * 30)
        filters.append(f"[{i}:v]{fit},tpad=stop_mode=clone:stop=2,trim=end_frame={boundary - frames}[v{i}]")
        frames = boundary
    video = "".join(f"[v{i}]" for i in range(len(shots))) + f"concat=n={len(shots)}:v=1:a=0"
    if watermark:
        font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        if not Path(font).exists() and sys.platform == "darwin":
            font = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
        face = f"fontfile={font}:" if Path(font).exists() else ""
        video += f",drawtext={face}text=crowdly.:fontsize={max(14, width // 28)}:fontcolor=0xC5FF38:x=w-tw-24:y=h-th-24:shadowy=2"
    filters.append(video + "[v]")
    for i, (start, end) in enumerate(audio):
        filters.append(f"[{len(shots)}:a]atrim=start={start:.6f}:end={end:.6f},asetpts=PTS-STARTPTS[a{i}]")
    filters.append("".join(f"[a{i}]" for i in range(len(audio))) + f"concat=n={len(audio)}:v=0:a=1[a]")
    if credits:
        cmd += ["-metadata", "artist=" + ", ".join(dict.fromkeys(credits[s[0]] for s in shots))]
    cmd += ["-filter_complex_threads", "2", "-filter_complex", ";".join(filters), "-map", "[v]", "-map", "[a]",
            "-map_metadata", "-1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", str(out_path)]
    subprocess.run(cmd, check=True)
    return len({shot[0] for shot in shots})


def render_clip(song_play, segments_by_video, out_path, *, credits=None):
    """song_play: SongPlay dict with "audioPath"; segments_by_video: {local_video_path: [segment, ...]}.
    Writes the mp4 to out_path. Each shot is encoded on its own (memory stays flat), the shots are joined
    without re-encoding, and the audio (studio track, sometimes the camera's live sound) is mixed in numpy."""
    song_audio = load_audio(song_play["audioPath"])
    beats, loud = beats_and_loudness(song_audio)
    p = plan(segments_by_video, beats, loud)
    if not p:
        raise ValueError("no synced segments")
    start, end, shots = p
    sources = dict.fromkeys(path for path, *_ in shots if path)
    attribution = ["-metadata", "artist=" + ", ".join(dict.fromkeys(credits[path] for path in sources))] if credits else []

    # live-sound candidates: one bar starting on each bar line, scored by the impact of that beat (+bonus at a cut)
    k = max(1, int(FPS))
    smooth = np.convolve(loud, np.ones(k) / k, "same")
    impact = lambda t: smooth[int(t * FPS):int((t + 2) * FPS)].mean() - smooth[max(0, int((t - 2) * FPS)):int(t * FPS)].mean()
    song_chroma, cam_chroma, cands = chroma(song_audio), {}, []
    bars = beats[::LIVE_BEATS]
    for path, vs0, t0, d0 in shots:
        if not path:
            continue
        if path not in cam_chroma:
            cam_chroma[path] = chroma(load_audio(path))
        for t in [t0] + [b for b in bars if t0 + 0.3 < b < t0 + d0 - 0.8]:
            after = [b for b in beats if t + 0.05 < b <= t0 + d0]
            short = len(after) < LIVE_BEATS
            d = (t0 + d0 if short else after[LIVE_BEATS - 1]) - t
            if d < 0.8:
                continue
            vs = vs0 + (t - t0)
            live = pcm(path, vs, d)
            clipped = float((np.abs(live) >= 0.98).mean()) if len(live) else 1.0
            cands.append((t, d, clarity(cam_chroma[path], song_chroma, vs, t, d), clipped,
                          float(impact(t)) + (CUT_BONUS if t == t0 else 0.0), path, vs, short))
    live = pick_live(cands, end - start)
    audio = mix(pcm(song_play["audioPath"], start, end - start), [(t, pcm(path, v, d)) for t, d, _, _, _, path, v, _ in live], start)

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
        wav = Path(tmp) / "audio.f32"
        wav.write_bytes(audio.astype(np.float32).tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(Path(tmp) / "list.txt"),
                        "-f", "f32le", "-ar", str(AR), "-ac", "2", "-i", str(wav),
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest",
                        *attribution, "-movflags", "+faststart", str(out_path)], check=True)
    return {"sourceCount": len(sources), "live": [(round(t, 1), round(d, 1)) for t, d, *_ in live]}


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
    # live sound: clear + undistorted only, loudest first, capped at LIVE_SHARE
    cands = [(0, 2.0, 0.80, 0.0, 0.9), (2, 2.0, 0.50, 0.0, 1.0), (4, 2.0, 0.90, 0.05, 1.0), (6, 2.0, 0.70, 0.0, 0.5),
             (8, 2.0, 0.75, 0.0, 0.7), (1, 2.0, 0.95, 0.0, 0.95)]
    got = [c[0] for c in pick_live(cands, 13.4)]
    assert got == [1, 8], got  # 2 unclear, 4 distorted, 0 overlaps the bigger hit 1; 30% of 13.4 s = 4 s -> two pieces
    shorts = [(10 * i, 1.0, 0.9, 0.0, 1.0 - i / 10, None, 0, True) for i in range(6)] + [(100, 3.7, 0.9, 0.0, 0.1, None, 0, False)]
    got = pick_live(shorts, 1000)
    assert sum(c[7] for c in got) == MAX_SHORT and any(not c[7] for c in got), got  # at most 3 short ones, full ones still allowed
    studio = np.full((AR, 2), 0.05, np.float32)
    out = mix(studio, [(0.6, np.full((AR // 4, 2), 0.01, np.float32))], 0.0)
    want = np.tanh(0.05 * LIVE_GAIN)
    assert abs(out[int(0.7 * AR)][0] - want) < 1e-3, out[int(0.7 * AR)]  # level-matched to the studio under it, +6 dB, limited
    assert abs(out[int((0.6 + LIVE_IN_S) * AR) + 1][0] - want) < 1e-3  # punched in within 10 ms
    assert abs(out[0][0] - 0.05) < 1e-6  # nothing before the build-up touched
    noise = np.random.default_rng(0).normal(0, 0.1, (AR, 2)).astype(np.float32)
    dull = muffle(noise)
    hi = lambda x: np.abs(np.fft.rfft(x[:, 0]))[np.fft.rfftfreq(len(x), 1 / AR) > 2000].mean()
    assert hi(dull[-AR // 4:]) < 0.5 * hi(noise[-AR // 4:]), "the end of the build-up is muffled"
    print("clips self-check OK", round(s, 2), round(e, 2), len(shots), "shots", file=sys.stderr)
