# Owner: BE2 (keremuteu). Stub: render the studio song with the synced videos fitted to it.
import shutil


def render_clip(song_play, segments_by_video, out_path):
    """song_play: SongPlay dict with "audioPath"; segments_by_video: {local_video_path: [segment, ...]}.
    Writes the mp4 to out_path."""
    shutil.copy(next(iter(segments_by_video)), out_path)
