"""Clip rendering: the studio song as audio, cutting between the synced cameras. Owner: BE1."""
import subprocess
import sys
import tempfile
from pathlib import Path

CUT_S = 3.0  # ponytail: fixed-length cuts; cut on beats/drops when sync exposes them
W, H = 720, 1280  # portrait, like the phones that filmed it


def plan(segments_by_video):
    """-> (start, end, [(path, video_start, song_start, duration), ...]) for the longest stretch of the song
    covered without gaps, switching camera every CUT_S when another camera covers the next slot."""
    segs = sorted((s["songStartS"], s["songStartS"] + s["durationS"], s["videoStartS"], p)
                  for p, ss in segments_by_video.items() for s in ss)
    if not segs:
        return None
    # longest gap-free stretch of song time
    best = cur = [segs[0][0], segs[0][1]]
    for a, b, _, _ in segs[1:]:
        if a <= cur[1]:
            cur[1] = max(cur[1], b)
        else:
            cur = [a, b]
        if cur[1] - cur[0] > best[1] - best[0]:
            best = list(cur)
    start, end = best

    shots, t, last = [], start, None
    while t < end - 0.05:
        covering = [s for s in segs if s[0] <= t < s[1]]
        # prefer a different camera than last time, then the one that covers the most of the next slot
        a, b, vs, p = max(covering, key=lambda s: (s[3] != last, min(s[1], t + CUT_S) - t))
        d = min(b, t + CUT_S, end) - t
        shots.append((p, vs + (t - a), t, d))
        t, last = t + d, p
    return start, end, shots


def render_clip(song_play, segments_by_video, out_path):
    """song_play: SongPlay dict with "audioPath"; segments_by_video: {local_video_path: [segment, ...]}.
    Writes the mp4 to out_path. Each shot is encoded on its own (memory stays flat for a full song),
    then the shots are joined without re-encoding and the studio audio is laid over them."""
    p = plan(segments_by_video)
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
    s, e, shots = plan({"a": [{"songStartS": 10, "videoStartS": 2, "durationS": 8}],
                        "b": [{"songStartS": 14, "videoStartS": 0, "durationS": 10}],
                        "c": [{"songStartS": 40, "videoStartS": 0, "durationS": 3}]})
    assert (s, e) == (10, 24), (s, e)  # longest gap-free stretch, 'c' is isolated
    assert abs(sum(d for *_, d in shots) - 14) < 1e-6, shots  # covers the stretch exactly
    assert all(shots[i][0] != shots[i - 1][0] for i in range(1, len(shots)) if 14 <= shots[i][2] < 18), shots  # switches when both cover
    assert shots[0] == ("a", 2, 10, 3.0), shots  # video time = videoStart + (song time - songStart)
    print("clips self-check OK", shots, file=sys.stderr)
