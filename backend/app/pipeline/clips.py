"""Clip rendering: build up to the moment the crowd loses it, hit it hard, and cut through every angle. Owner: BE1.

1. Beats + loudness come from the studio track. The drop = the beat with the most hype: the song's loudness jump
   plus the crowd's reaction right after it (hype_curve: phones louder than the song, picture moving and flashing),
   plus how many angles filmed the seconds after it. The clip starts LEAD_BEATS before it and ends on a beat.
2. Only confirmed synced segments are used, so what you see is what was playing at that moment. The window
   prefers moments the cameras cover; a moment nobody filmed is black (rare).
   With recording times, only segments from one real pass through the song are used (see same_pass), so the
   clip follows the show in the order it happened.
3. The edit: the build-up holds one camera (BUILD_BEATS per shot); a hard cut lands exactly on the drop with a
   white flash and a zoom punch; then DROP_BEATS of FAST_BEATS cuts sweeping through every angle (left -> center
   -> right), each with a small punch; after that a bar per shot (FAST_BEATS in the loudest moments).
   Every cut goes to the camera that has been off screen the longest, so all angles get used, not two in turn.
4. The sound is only the cameras' own audio: whichever phone is on screen, level-matched, crossfaded at the cuts.
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

from app.pipeline.sync import FPS, HOP, load_audio

CLIP_S = 30.0  # target clip length: TikTok/Reels length, and short enough that the angles stay rich
LEAD_BEATS = 16  # build-up: start 4 bars before the drop
BUILD_BEATS = 8  # build-up shots: 2 bars, one long hold
DROP_BEATS = 16  # after the drop: 4 bars of FAST_BEATS cuts
CROWD_AFTER_S = 4.0  # the crowd's reaction is measured over this long after a candidate drop
ANGLES_AFTER_S, MAX_ANGLES = 8.0, 4  # ...and the angles filming after it and across the clip (more is better, up to 4)
PUNCH, SMALL_PUNCH, PUNCH_S, FLASH_S = 0.15, 0.06, 0.35, 0.25  # zoom-in that settles, white flash on the drop
FADE_OUT_S = 2.0  # picture to black and sound to silence together at the end
MOTION_FPS = 10  # frames per second sampled for picture motion
RISE_BEFORE_S, RISE_AFTER_S = 4.0, 2.0  # impact = loudness after minus loudness before
BAR_BEATS = 4  # normal shot: one bar (~1.9 s at 129 BPM)
FAST_BEATS = 2  # shot length in the loudest moments
FAST_LOUD = 0.8  # "loudest" = loudness at the cut >= this share of the window's max
FALLBACK_CUT_S = 2.0  # when no beat is found
MIN_SHOT_S = 0.5  # never cut to a camera that can't hold this long
AR = 44100  # output audio rate
PHONE_RMS = 0.12  # every camera's sound is brought to this level
PHONE_FADE_S = 0.04  # ...and crossfaded at each cut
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


def rank(x):
    """Each value's percentile within x, 0..1: compares a camera with itself, whatever its level or exposure."""
    return np.argsort(np.argsort(x)) / max(len(x) - 1, 1) if len(x) else x


def hype_curve(segments_by_video, loudness):
    """The crowd's reaction per sync frame of the song, 0..1, averaged over the cameras filming each moment:
    the phone louder than the song at that point (screaming, singing along) plus the picture moving and
    flashing (jumping, hands up, pyro, strobes)."""
    n = len(loudness)
    total, count, studio = np.zeros(n), np.zeros(n), rank(loudness)
    for path, ss in segments_by_video.items():
        audio = load_audio(path)
        m = len(audio) // HOP
        if not m:
            continue
        phone = rank(np.sqrt((audio[:m * HOP].reshape(m, HOP) ** 2).mean(axis=1)))
        raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-an", "-vf", f"fps={MOTION_FPS},scale=36:64,format=gray",
                              "-f", "rawvideo", "-"], capture_output=True).stdout
        px = np.frombuffer(raw, np.uint8).reshape(-1, 36 * 64).astype(float)
        if len(px) > 1:
            moving = np.abs(np.diff(px, axis=0)).mean(axis=1) + np.maximum(np.diff(px.mean(axis=1)), 0)  # motion + flashes
            motion = rank(np.interp(np.arange(m) / FPS, np.arange(1, len(px)) / MOTION_FPS, moving))
        else:
            motion = np.zeros(m)
        for s in ss:
            a, b = int(s["songStartS"] * FPS), min(n, int((s["songStartS"] + s["durationS"]) * FPS))
            v = np.arange(a, b) - int(round((s["songStartS"] - s["videoStartS"]) * FPS))  # song frame -> video frame
            ok = (v >= 0) & (v < m)
            f, v = np.arange(a, b)[ok], v[ok]
            total[f] += 0.5 * np.maximum(phone[v] - studio[f], 0) + 0.5 * motion[v]
            count[f] += 1
    crowd = total / np.maximum(count, 1)
    k = max(1, int(FPS))
    crowd = np.convolve(crowd, np.ones(k) / k, "same") if n else crowd
    return crowd / (crowd.max() or 1)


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


def plan(segments_by_video, beats, loudness, crowd=None):
    """crowd: hype_curve(...) or None. -> (start, end, [(path or None for black, video_start, song_start, duration), ...],
    drop, drop_end) or None."""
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
    crowd = np.zeros(n) if crowd is None else crowd
    filmed = np.nonzero(any_cov)[0]
    last_filmed = (filmed[-1] + 1) / FPS if len(filmed) else song_s  # no point running on after the last camera stops

    # 1. the drop and the window
    k = max(1, int(FPS))
    smooth = np.convolve(loudness, np.ones(k) / k, "same") if n else loudness
    smooth = smooth / (smooth.max() or 1)
    grid = beats if len(beats) > LEAD_BEATS else list(np.arange(0, song_s, 0.5))
    best = None
    for i, t in enumerate(grid):
        if i < LEAD_BEATS and len(beats) > LEAD_BEATS:
            continue
        start = grid[i - LEAD_BEATS] if len(beats) > LEAD_BEATS else max(0.0, t - LEAD_BEATS * 0.5)
        end = min(song_s, last_filmed, start + CLIP_S)
        f = int(t * FPS)
        before, after = smooth[max(0, f - int(RISE_BEFORE_S * FPS)):f], smooth[f:f + int(RISE_AFTER_S * FPS)]
        if end - start < 1 or not len(before) or not len(after):
            continue
        rise = after.mean() - before.mean()
        g, react, fast = frames(start, end), frames(t, t + CROWD_AFTER_S), frames(t, t + ANGLES_AFTER_S)
        avg = lambda x: float(x.mean()) if len(x) else 0.0
        angles = 0.5 * avg(np.minimum(conf_n[fast], MAX_ANGLES)) + 0.5 * avg(np.minimum(conf_n[g], MAX_ANGLES))  # after the drop + whole clip
        hype = max(rise, 0) + 0.5 * avg(crowd[react]) + 0.3 * angles  # angles weigh most: variety is what sells it
        score = hype * any_cov[g].mean() ** 2 + 0.01 * any_cov[g].mean() + 0.05 * (conf_n[g] >= 2).mean()
        if not best or score > best[0]:
            best = (score, start, end, i, t)
    if not best:
        return None
    _, start, end, j, drop = best
    if len(beats) > LEAD_BEATS:  # end on a beat, so the clip loops cleanly
        end = max([b for b in beats if drop < b <= end] or [end])

    # 2. cut points on the beat
    win = smooth[frames(start, end)]
    peak = win.max() if len(win) else 1
    drop_end = end
    if len(beats) > LEAD_BEATS:
        cuts = [beats[j - k] for k in range(BUILD_BEATS, LEAD_BEATS, BUILD_BEATS)] + [drop]  # held build-up, cut on the drop
        drop_end = beats[min(j + DROP_BEATS, len(beats) - 1)]
        i = j
        while i < len(beats) and beats[i] < end:
            i += FAST_BEATS if i < j + DROP_BEATS or smooth[min(int(beats[i] * FPS), n - 1)] >= FAST_LOUD * peak else BAR_BEATS
            if i < len(beats) and beats[i] < end:
                cuts.append(beats[i])
    else:
        cuts = [drop] + list(np.arange(start + FALLBACK_CUT_S, end, FALLBACK_CUT_S))
    edges = [start] + sorted(c for c in cuts if c - start > 0.3 and end - c > FADE_OUT_S) + [end]  # no cut inside the fade-out

    # 3. who covers each slot, sweeping between neighbours
    def options(t):
        return [(p, b, off) for p, c in cams.items() for a, b, off in c["conf"] if a <= t + 0.01 and b > t + 0.05]

    shots, last, seen, t = [], None, {}, start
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
        # the camera off screen the longest; ties: in the build-up the one that can hold longest, else the nearest
        # neighbour (a sweep across the crowd rather than jumping side to side)
        tie = (lambda o: -o[1]) if t < drop - 0.01 else (lambda o: abs(x(o[0]) - x(last)) if last in cams else x(o[0]))
        p, b, off = min(others, key=lambda o: (seen.get(o[0], -1), tie(o)))
        d = min(b, nxt) - t
        shots.append((p, t - off, t, d))
        seen[p] = len(shots)
        last, t = p, t + d

    merged = []  # a camera that keeps rolling across a cut point is one shot
    for s in shots:
        if merged and merged[-1][0] == s[0] and (s[0] is None or abs(merged[-1][1] + merged[-1][3] - s[1]) < 0.02):
            m = merged.pop()
            s = (m[0], m[1], m[2], m[3] + s[3])
        merged.append(s)
    return start, end, merged, drop, drop_end


def pcm(path, ss, dur):
    """Stereo float audio at AR."""
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{ss:.3f}", "-t", f"{dur:.3f}", "-i", str(path), "-vn",
                          "-ac", "2", "-ar", str(AR), "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


def phone_track(shots, start, end):
    """The soundtrack: each shot's own camera audio, level-matched and crossfaded at the cuts. Nothing from the studio track."""
    out, f = np.zeros((int((end - start) * AR), 2), np.float32), int(PHONE_FADE_S * AR)
    for path, vs, t, d in shots:
        if not path:
            continue
        lead = min(PHONE_FADE_S, vs)
        x = pcm(path, vs - lead, d + lead + PHONE_FADE_S)
        if not len(x):
            continue
        x = x * (PHONE_RMS / max(float(np.sqrt((x ** 2).mean())), 1e-6))
        w = np.ones(len(x), np.float32)
        k = min(2 * f, len(x) // 2)
        w[:k], w[len(x) - k:] = np.linspace(0, 1, k), np.linspace(1, 0, k)
        a = int((t - start - lead) * AR)
        lo, hi = max(a, 0), min(a + len(x), len(out))
        if hi > lo:
            out[lo:hi] += (x * w[:, None])[lo - a:hi - a]
    return np.tanh(out)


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
    """Render the ordered, trimmed shots; the sound is each shot's own camera audio (phone_track)."""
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
    timeline, elapsed_s = [], 0.0
    for path, vs, start, duration in shots:
        cmd += ["-threads", "2", "-ss", f"{vs:.6f}", "-t", f"{duration:.6f}", "-i", str(path)]
        timeline.append((path, vs, elapsed_s, duration))  # placed on the edit's own clock, not the song's
        elapsed_s += duration
    tmp = tempfile.TemporaryDirectory()
    wav = Path(tmp.name) / "audio.f32"
    wav.write_bytes(phone_track(timeline, 0.0, elapsed_s).astype(np.float32).tobytes())
    cmd += ["-f", "f32le", "-ar", str(AR), "-ac", "2", "-i", str(wav)]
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
    if credits:
        cmd += ["-metadata", "artist=" + ", ".join(dict.fromkeys(credits[s[0]] for s in shots))]
    cmd += ["-filter_complex_threads", "2", "-filter_complex", ";".join(filters), "-map", "[v]", "-map", f"{len(shots)}:a",
            "-map_metadata", "-1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", str(out_path)]
    try:
        subprocess.run(cmd, check=True)
    finally:
        tmp.cleanup()
    return len({shot[0] for shot in shots})


def render_clip(song_play, segments_by_video, out_path, *, credits=None):
    """song_play: SongPlay dict with "audioPath"; segments_by_video: {local_video_path: [segment, ...]}.
    Writes the mp4 to out_path. Each shot is encoded on its own (memory stays flat), the shots are joined
    without re-encoding, and the sound is the cameras' own audio (phone_track). The studio track is only used
    to find the beats and the clip window."""
    song_audio = load_audio(song_play["audioPath"])
    beats, loud = beats_and_loudness(song_audio)
    p = plan(segments_by_video, beats, loud, hype_curve(same_pass(segments_by_video), loud))
    if not p:
        raise ValueError("no synced segments")
    start, end, shots, drop, drop_end = p
    sources = dict.fromkeys(path for path, *_ in shots if path)
    attribution = ["-metadata", "artist=" + ", ".join(dict.fromkeys(credits[path] for path in sources))] if credits else []

    audio = phone_track(shots, start, end)
    k = min(len(audio), int(FADE_OUT_S * AR))
    audio[len(audio) - k:] *= np.linspace(1, 0, k, dtype=np.float32)[:, None] ** 2  # sound fades out with the picture
    fit = f"scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,fps=30,setsar=1"
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for i, (path, vs, t, d) in enumerate(shots):
            f = Path(tmp) / f"{i:04d}.mp4"
            src = ["-ss", f"{vs:.3f}", "-t", f"{d:.3f}", "-i", str(path)] if path else ["-f", "lavfi", "-t", f"{d:.3f}", "-i", f"color=black:s={W}x{H}:r=30"]
            vf = fit
            if path and drop - 0.02 <= t < drop_end - 0.02:  # zoom punch that settles; the drop itself also flashes white
                z = PUNCH if abs(t - drop) < 0.02 else SMALL_PUNCH
                vf += f",scale=w=trunc(iw*(1+{z}*max(0\\,1-t/{PUNCH_S}))/2)*2:h=-2:eval=frame,crop={W}:{H}"
                if abs(t - drop) < 0.02:
                    vf += f",fade=t=in:st=0:d={FLASH_S}:color=white"
            if i == len(shots) - 1:  # plan() never cuts inside the fade, so it fits in the last shot
                vf += f",fade=t=out:st={max(d - FADE_OUT_S, 0):.3f}:d={min(FADE_OUT_S, d):.3f}"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *src, "-an", "-vf", vf,
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", str(f)], check=True)
            files.append(f)
        (Path(tmp) / "list.txt").write_text("".join(f"file '{f}'\n" for f in files))
        wav = Path(tmp) / "audio.f32"
        wav.write_bytes(audio.astype(np.float32).tobytes())
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(Path(tmp) / "list.txt"),
                        "-f", "f32le", "-ar", str(AR), "-ac", "2", "-i", str(wav),
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest",
                        *attribution, "-movflags", "+faststart", str(out_path)], check=True)
    return {"sourceCount": len(sources), "dropS": drop}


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
    s, e, shots, drop, drop_end = plan(segs, beats, loud)
    assert abs(drop - 30) < 1e-6 and abs(s - 22) < 1e-6 and abs(e - (s + CLIP_S)) < 1e-6, (drop, s, e)  # 4 bars before the drop; ends on a beat
    assert any(abs(t - 30) < 1e-6 for _, _, t, _ in shots), shots  # a hard cut exactly on the drop
    assert shots[-1][3] >= FADE_OUT_S - 1e-6, shots  # the fade-out fits in the last shot
    assert [round(d, 2) for _, _, t, d in shots if 30 <= t < drop_end][:3] == [1.0, 1.0, 1.0], shots  # then 2-beat cuts
    # two equal loudness jumps (15 s and 30 s): the one the crowd reacts to is the drop
    f = np.arange(int(60 * FPS))
    steps = np.where(f < 15 * FPS, 0.2, np.where(f < 30 * FPS, 0.5, 0.8))
    both = {"a": [{"songStartS": 0, "videoStartS": 0, "durationS": 60}], "b": [{"songStartS": 0, "videoStartS": 0, "durationS": 60}]}
    for at in (15, 30):
        roar = ((f >= at * FPS) & (f < (at + 4) * FPS)).astype(float)
        assert abs(plan(both, beats, steps, roar)[3] - at) < 1e-6, (at, plan(both, beats, steps, roar)[3])
    offs = {"a": 20, "b": 25, "c": 45}
    assert all(p is None or abs(vs - (t - offs[p])) < 1e-6 for p, vs, t, _ in shots), shots  # video time = song time - offset
    assert all(x[0] != y[0] for x, y in zip(shots, shots[1:])), shots  # merged: no cut to the same camera
    rot = plan({k: [{"songStartS": 0, "videoStartS": 0, "durationS": 60, "x": x}] for k, x in (("l", 0.1), ("m", 0.5), ("r", 0.9))}, beats, loud)[2]
    assert all(len({p for p, *_ in rot[i:i + 3]}) == 3 for i in range(len(rot) - 2)), rot  # 3 cameras: each gets used in turn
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
    # phone audio: a loud and a quiet camera end up at the same level, with no gap at the cut
    with tempfile.TemporaryDirectory() as tmp:
        for name, vol in (("loud", 0.5), ("quiet", 0.05)):
            subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=frequency=440:duration=4,volume={vol}",
                            "-ac", "2", f"{tmp}/{name}.wav"], check=True)
        track = phone_track([(f"{tmp}/loud.wav", 0.5, 0.0, 1.5), (f"{tmp}/quiet.wav", 2.0, 1.5, 1.5)], 0.0, 3.0)
        rms = lambda a, b: float(np.sqrt((track[int(a * AR):int(b * AR)] ** 2).mean()))
        assert abs(rms(0.2, 1.3) - rms(1.7, 2.8)) < 0.01, (rms(0.2, 1.3), rms(1.7, 2.8))  # level-matched
        assert rms(1.45, 1.55) > 0.5 * rms(0.2, 1.3)  # crossfade, not a dropout at the cut
    print("clips self-check OK", round(s, 2), round(e, 2), len(shots), "shots", file=sys.stderr)
