"""Audio sync against the studio tracks in data/songs/. Owner: BE1.

Video audio and studio tracks become chroma sequences (12 pitch classes per frame): robust to crowd noise,
phone EQ and live vs studio timbre. Overlapping windows of the video vote for one offset per candidate song
(songs playing around capturedAt); windows that agree with the winning offset merge into segments.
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
MIN_Z = 5.0  # how far the winning offset's average vote must stand above all other offsets
MIN_SCORE = 0.5  # a window counts as synced if its similarity at the winning offset reaches this
MIN_VOTES = 3  # offsets backed by fewer windows are ignored (edge effects)
OFFSET_TOL = 3  # frames of drift allowed around the winning offset
# ponytail: tuned on E85 live TikTok clips (z 5.3-6.3, synced windows 0.5-0.7); one offset per song per video, add drift tracking if long clips slip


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


def similarities(win, song):
    """Mean cosine similarity of the window with the song at every song frame."""
    return sum(np.correlate(song[:, c], win[:, c], "valid") for c in range(12)) / len(win)


def match(video, songs):
    """video: chroma of the video audio; songs: {songPlayId: chroma}. -> segments (contract shape).

    Every window votes for an offset (song frame - video frame) with its similarity at each position; the offset
    with the highest average vote wins if it stands out (z). Live audio vs studio is too weak per 4 s window,
    but consistent across windows. Windows that agree with the winning offset become segments."""
    w = int(WINDOW_S * FPS)
    starts = list(range(0, len(video) - w + 1, w // 2))
    if starts and starts[-1] + w < len(video):
        starts.append(len(video) - w)  # last window flush with the end, so the tail of short clips isn't lost
    starts = [a for a in starts if video[a:a + w].any()]
    n_v = len(video)

    found = []  # (z, songPlayId, offset, {window start: similarity at that offset})
    for sid, song in songs.items():
        if len(song) < w or not starts:
            continue
        per = {a: similarities(video[a:a + w], song) for a in starts}
        votes, count = np.zeros(len(song) + n_v), np.zeros(len(song) + n_v)
        for a, sims in per.items():
            idx = np.arange(len(sims)) - a + n_v
            votes[idx] += sims
            count[idx] += 1
        mean = np.where(count >= min(MIN_VOTES, len(per)), votes / np.maximum(count, 1), np.nan)
        if np.isnan(mean).all():
            continue
        d = int(np.nanargmax(mean))
        z = (mean[d] - np.nanmean(mean)) / (np.nanstd(mean) + 1e-9)
        off = d - n_v
        at = {a: float(sims[max(0, a + off - OFFSET_TOL):a + off + OFFSET_TOL + 1].max())
              for a, sims in per.items() if 0 <= a + off < len(sims)}
        if z >= MIN_Z:
            found.append((z, sid, off, at))

    claimed, segments = set(), []
    for z, sid, off, at in sorted(found, reverse=True):  # a stretch of video belongs to the best-matching song
        cur = None
        for a in sorted(at):
            if at[a] < MIN_SCORE or a in claimed:
                continue
            claimed.add(a)
            if cur and a <= cur["end"] + w:  # same offset: a short gap (crowd noise drowning the music) stays one segment
                cur["end"] = a + w
            else:
                cur = {"songPlayId": sid, "a": a, "off": off, "end": a + w}
                segments.append(cur)
    return [{"songPlayId": s["songPlayId"], "songStartS": round((s["a"] + s["off"]) / FPS, 3), "videoStartS": round(s["a"] / FPS, 3),
             "durationS": round((s["end"] - s["a"]) / FPS, 3)} for s in sorted(segments, key=lambda s: s["a"])]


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
