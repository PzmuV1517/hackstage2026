"""Audio sync against the studio tracks in data/songs/. Owner: BE1.

Video audio and studio tracks become chroma sequences (12 pitch classes per frame): robust to crowd noise,
phone EQ and live vs studio timbre. Each window finds its own best position; runs of windows that agree become
segments, so a live show that repeats or skips parts maps piece by piece (every song with a studio track is tried).
"""
import subprocess
from functools import lru_cache

import numpy as np

from app.festival import SONG_PLAYS

SR = 11025
HOP = 512  # ~46 ms per frame
FPS = SR / HOP
WINDOW_S = 8.0  # long enough to span 2+ bars, so loops are less ambiguous
STEP_S = 2.0
MIN_SCORE = 0.5  # window's best similarity must reach this
MIN_RUN = 3  # windows (= 12 s of video) a position must hold to become a segment
OFFSET_TOL = 4  # frames (~0.19 s) of jitter allowed around a position
PEAKS = 5  # candidate positions taken from each window
NONE_SCORE = 0.45  # score of "not the song" (crowd noise, talking): positions must beat it
SWITCH = 0.3  # cost of changing position: the show must clearly jump, a chorus that sounds the same isn't enough
# ponytail: tuned on the E85 live TikTok clips; loops repeating every 4 bars are why one window alone isn't trusted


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

    Every WINDOW_S window scores every candidate position (song, offset). A best-path search (Viterbi) then picks one
    position per window, paying SWITCH to change position, with a "not the song" state for crowd noise. So a
    recording keeps following the song in order unless the sound clearly says the show jumped (live shows repeat
    and skip parts): repeated choruses or loops that sound the same can't cause a jump, a real rearrangement can."""
    w, step = int(WINDOW_S * FPS), int(STEP_S * FPS)
    starts = [a for a in range(0, len(video) - w + 1, step) if video[a:a + w].any()]
    if not starts:
        return []
    sims = {sid: [similarities(video[a:a + w], song) for a in starts] for sid, song in songs.items() if len(song) >= w}

    # candidate positions: the top peaks of every window, clustered per song
    cands = []
    for sid, per in sims.items():
        offs = []
        for a, sm in zip(starts, per):
            sm = sm.copy()
            for _ in range(PEAKS):
                k = int(sm.argmax())
                if sm[k] < MIN_SCORE:
                    break
                offs.append(k - a)
                sm[max(0, k - int(FPS)):k + int(FPS)] = -1
        offs.sort()
        group = []
        for o in offs + [None]:
            if group and (o is None or o - group[-1] > OFFSET_TOL):
                if len(group) >= 2:
                    cands.append((sid, int(np.median(group))))
                group = []
            if o is not None:
                group.append(o)
    if not cands:
        return []

    # score[i][j]: window i at candidate j (best within OFFSET_TOL); last column = not the song
    score = np.full((len(starts), len(cands) + 1), NONE_SCORE)
    for j, (sid, off) in enumerate(cands):
        for i, (a, sm) in enumerate(zip(starts, sims[sid])):
            k = a + off
            score[i, j] = sm[max(0, k - OFFSET_TOL):k + OFFSET_TOL + 1].max() if -OFFSET_TOL <= k < len(sm) + OFFSET_TOL else -1
    total, back = score[0].copy(), np.zeros(score.shape, int)
    for i in range(1, len(starts)):
        stay, jump = total, total.max() - SWITCH
        back[i] = np.where(stay >= jump, np.arange(len(total)), int(total.argmax()))
        total = np.maximum(stay, jump) + score[i]
    path = [int(total.argmax())]
    for i in range(len(starts) - 1, 0, -1):
        path.append(back[i][path[-1]])
    path.reverse()

    runs, cur = [], []
    for i, j in enumerate(path):
        if cur and j == cur[-1][1]:
            cur.append((i, j))
            continue
        if cur:
            runs.append(cur)
        cur = [(i, j)]
    runs.append(cur)
    runs = [r for r in runs if r[0][1] < len(cands) and len(r) >= MIN_RUN and np.mean([score[i, j] for i, j in r]) >= MIN_SCORE]

    segments = []
    for n, run in enumerate(runs):
        sid, off = cands[run[0][1]]
        first, last = starts[run[0][0]], starts[run[-1][0]]
        a, end = first, last + w
        if n > 0 and runs[n - 1][-1][0] + 1 == run[0][0]:  # touching runs: split between their window centres
            a = (starts[runs[n - 1][-1][0]] + first) // 2 + w // 2
        if n + 1 < len(runs) and runs[n + 1][0][0] == run[-1][0] + 1:
            end = (last + starts[runs[n + 1][0][0]]) // 2 + w // 2
        a, end = max(a, -off), min(end, len(songs[sid]) - off)
        if end - a >= w // 2:
            segments.append({"songPlayId": sid, "songStartS": round((a + off) / FPS, 3), "videoStartS": round(a / FPS, 3),
                             "durationS": round((end - a) / FPS, 3)})
    return segments


def sync_segments(path, captured_at):
    """-> list of {"songPlayId", "songStartS", "videoStartS", "durationS"}; only properly synced parts.
    Sound only: every song with a studio track is a candidate, the recording time is not used."""
    # ponytail: matches against the whole library; pre-filter by captured_at (setlist time +- SLACK) once there are hundreds of tracks
    candidates = {id: song_chroma(sp["audioPath"]) for id, sp in SONG_PLAYS.items() if sp["audioPath"].exists()}
    return match(chroma(load_audio(path)), candidates) if candidates else []


if __name__ == "__main__":  # self-check: python3 -m app.pipeline.sync (from backend/)
    rng = np.random.default_rng(0)
    t = np.arange(int(SR * 0.25)) / SR
    tone = lambda n: np.sin(2 * np.pi * 440 * 2 ** ((n - 69) / 12) * t) + 0.5 * np.sin(4 * np.pi * 440 * 2 ** ((n - 69) / 12) * t)
    song = np.concatenate([tone(n) for n in rng.integers(48, 72, 480)]).astype(np.float32)  # 120 s, no repeats
    other = np.concatenate([tone(n) for n in rng.integers(48, 72, 480)]).astype(np.float32)
    phone = lambda x: (np.convolve(x * 0.3, np.ones(8) / 8, "same") + rng.normal(0, 0.1, len(x))).astype(np.float32)

    clip = phone(song[int(23.4 * SR):int(43.4 * SR)])  # 20 s from 23.4 s
    segs = match(chroma(clip), {"s": chroma(song), "o": chroma(other)})
    assert len(segs) == 1 and segs[0]["songPlayId"] == "s", segs
    assert abs(segs[0]["songStartS"] - segs[0]["videoStartS"] - 23.4) < 0.1, segs
    assert match(chroma(clip), {"o": chroma(other)}) == [], "must not match the wrong song"

    # live show rearranged: 20 s from 10 s, then it jumps to 70 s for 20 s
    live = phone(np.concatenate([song[10 * SR:30 * SR], song[70 * SR:90 * SR]]))
    segs = match(chroma(live), {"s": chroma(song)})
    offs = sorted(round(x["songStartS"] - x["videoStartS"]) for x in segs)
    assert offs == [10, 50], segs  # two parts, each mapped to where it really is in the song
    assert abs(segs[1]["videoStartS"] - 20) <= 1.1, segs  # the jump is placed within a second
    print("sync self-check OK", segs)
