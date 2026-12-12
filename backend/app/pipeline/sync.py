"""Audio sync against the studio tracks in data/songs/. Owner: BE1.

Video audio and studio tracks become chroma sequences (12 pitch classes per frame): robust to crowd noise,
phone EQ and live vs studio timbre. The video is cut into windows; each window is matched against every
candidate song (playing around capturedAt) and kept only if the match is clearly better than chance.
Consecutive kept windows with the same offset merge into one segment.
"""
import subprocess
from datetime import timedelta
from functools import lru_cache

import numpy as np

from app.festival import SONG_PLAYS

SR = 11025
HOP = 512  # ~46 ms per frame
FPS = SR / HOP
WINDOW_S = 4.0
SLACK = timedelta(minutes=10)  # setlist times are estimates
MIN_SCORE = 0.5  # mean cosine similarity of the window's (centred) chroma with the song
MIN_Z = 5.0  # how far above the other offsets the best one must stand
# ponytail: thresholds tuned on synthetic audio (right song ~0.83/z 7, wrong song ~0.3/z 3.7); retune on real clips + studio tracks
OFFSET_TOL = 3  # frames: windows within this offset drift belong to the same segment


def load_audio(path):
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True).stdout  # no audio track -> empty -> no match
    return np.frombuffer(raw, np.float32)


def chroma(audio):
    """(frames, 12) unit-length pitch-class vectors; silent frames are zero."""
    n = 2048
    if len(audio) < n:
        return np.zeros((0, 12), np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(audio, n)[::HOP] * np.hanning(n)
    mag = np.abs(np.fft.rfft(frames, axis=1))
    freqs = np.fft.rfftfreq(n, 1 / SR)
    keep = (freqs > 55) & (freqs < 4000)
    pitch = np.round(12 * np.log2(freqs[keep] / 440)).astype(int) % 12
    c = np.zeros((len(frames), 12), np.float32)
    np.add.at(c.T, pitch, mag[:, keep].T)
    c = np.log1p(c)
    c -= c.mean(axis=1, keepdims=True)  # centred: unrelated frames score ~0 instead of ~0.9
    norm = np.linalg.norm(c, axis=1, keepdims=True)
    loud = norm[:, 0] > 1e-3 * (norm.max() or 1)
    c[loud] /= norm[loud]
    c[~loud] = 0
    return c


@lru_cache(maxsize=64)
def song_chroma(path):
    return chroma(load_audio(path))


def best_offset(win, song):
    """(offset in song frames, mean similarity, z-score) of the window over every position in the song."""
    w = len(win)
    if len(song) < w:
        return 0, 0.0, 0.0
    sims = sum(np.correlate(song[:, c], win[:, c], "valid") for c in range(12)) / w
    k = int(sims.argmax())
    return k, float(sims[k]), float((sims[k] - sims.mean()) / (sims.std() + 1e-9))


def match(video, songs):
    """video: chroma of the video audio; songs: {songPlayId: chroma}. -> segments (contract shape)."""
    w = int(WINDOW_S * FPS)
    hits = []  # (window start frame, song id, song frame)
    starts = list(range(0, len(video) - w + 1, w))
    if starts and starts[-1] + w < len(video):
        starts.append(len(video) - w)  # last window flush with the end, so the tail of short clips isn't lost
    for a in starts:
        win = video[a:a + w]
        if not win.any():
            continue
        scored = [(best_offset(win, s), sid) for sid, s in songs.items()]
        if not scored:
            break
        (k, score, z), sid = max(scored, key=lambda x: x[0][2])
        if score >= MIN_SCORE and z >= MIN_Z:
            hits.append((a, sid, k))

    segments = []
    for a, sid, k in hits:
        last = segments[-1] if segments else None
        if (last and last["songPlayId"] == sid and a <= last["_end"]
                and abs((k - a) - (last["_k"] - last["_a"])) <= OFFSET_TOL):
            last["_end"] = a + w
        else:
            segments.append({"songPlayId": sid, "_a": a, "_k": k, "_end": a + w})
    return [{"songPlayId": s["songPlayId"], "songStartS": round(s["_k"] / FPS, 3), "videoStartS": round(s["_a"] / FPS, 3),
             "durationS": round((s["_end"] - s["_a"]) / FPS, 3)} for s in segments]


def sync_segments(path, captured_at):
    """-> list of {"songPlayId", "songStartS", "videoStartS", "durationS"}; only properly synced parts."""
    audio = load_audio(path)
    end = captured_at + timedelta(seconds=len(audio) / SR)
    candidates = {id: song_chroma(sp["audioPath"]) for id, sp in SONG_PLAYS.items()
                  if sp["audioPath"].exists()
                  and sp["startsAtDt"] - SLACK <= end and captured_at <= sp["startsAtDt"] + timedelta(seconds=sp["durationS"]) + SLACK}
    return match(chroma(audio), candidates) if candidates else []


if __name__ == "__main__":  # self-check: python3 -m app.pipeline.sync (from backend/)
    rng = np.random.default_rng(0)
    t = np.arange(int(SR * 0.25)) / SR
    notes = rng.integers(48, 72, 240)  # 60 s "song": random notes, 0.25 s each, with a harmonic
    song = np.concatenate([np.sin(2 * np.pi * 440 * 2 ** ((n - 69) / 12) * t) + 0.5 * np.sin(4 * np.pi * 440 * 2 ** ((n - 69) / 12) * t)
                           for n in notes]).astype(np.float32)
    other = np.concatenate([np.sin(2 * np.pi * 440 * 2 ** ((n - 69) / 12) * t) for n in rng.integers(48, 72, 240)]).astype(np.float32)
    start = int(23.4 * SR)
    clip = song[start:start + 15 * SR] * 0.3
    clip = np.convolve(clip, np.ones(8) / 8, "same") + rng.normal(0, 0.1, len(clip)).astype(np.float32)  # phone EQ + crowd noise
    clip = np.concatenate([rng.normal(0, 0.1, 2 * SR).astype(np.float32), clip])  # 2 s of noise before the music

    segs = match(chroma(clip), {"s": chroma(song), "o": chroma(other)})
    assert segs and segs[0]["songPlayId"] == "s", segs
    assert abs(segs[0]["songStartS"] - (23.4 + (segs[0]["videoStartS"] - 2))) < 0.1, segs
    assert match(chroma(clip), {"o": chroma(other)}) == [], "must not match the wrong song"
    print("sync self-check OK", segs)
