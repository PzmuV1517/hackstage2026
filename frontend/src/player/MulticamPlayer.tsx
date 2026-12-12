import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useEvent } from 'expo';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { AudioLines, Camera, ChevronLeft, Pause, Play, RotateCcw, RotateCw } from 'lucide-react-native';
import type { Multicam } from '../../../contract/types';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { ClipAction } from './ClipAction';
import { Original } from './Original';
import { Action } from './Screen';

type Angle = Multicam['cameras'][number];

function timestamp(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

function CameraVideo({ camera, time, playing }: { camera: Angle; time: number; playing: boolean }) {
  const video = useVideoPlayer(camera.url, player => {
    player.muted = true;
    player.audioMixingMode = 'mixWithOthers';
  });
  const initialSeek = useRef(true);
  const { status } = useEvent(video, 'statusChange', { status: video.status });
  useEffect(() => {
    if (status !== 'readyToPlay') return;
    const target = camera.videoStartS + (time - camera.songStartS);
    if (initialSeek.current || Math.abs(video.currentTime - target) > (playing ? 0.35 : 0.05)) {
      video.currentTime = target;
      initialSeek.current = false;
    }
    if (playing && !video.playing) video.play();
    if (!playing && video.playing) video.pause();
  }, [time, playing, camera, status, video]);

  if (status === 'error') return <Label>This angle couldn’t load.</Label>;
  return <VideoView style={{ width: '100%', height: '100%' }} player={video} nativeControls={false}
    contentFit="contain" playsInline />;
}

type Props = { data: Multicam; videoId?: string; start?: number };

export function MulticamPlayer({ data: { songPlay, cameras }, videoId, start }: Props) {
  const audio = useAudioPlayer(songPlay.audioUrl, { updateInterval: 100 });
  const status = useAudioPlayerStatus(audio);
  const [selected, setSelected] = useState(videoId);
  const [watching, setWatching] = useState<string>();
  const [width, setWidth] = useState(0);
  const [error, setError] = useState('');
  const positioned = useRef(false);
  const duration = Math.min(songPlay.durationS, status.duration || songPlay.durationS);
  const time = Math.min(status.currentTime, duration);
  const available = cameras.filter(c => c.songStartS <= time && time < c.songStartS + c.durationS);
  const current = available.find(c => c.videoId === selected) ?? available.at(0);
  const next = !current && cameras.filter(c => c.songStartS > time && c.songStartS < duration)
    .sort((a, b) => a.songStartS - b.songStartS)[0];

  useEffect(() => {
    if (!positioned.current && status.duration > 0 && start && start > 0 && start < duration) {
      positioned.current = true;
      audio.seekTo(start).catch(() => setError('Couldn’t jump to this recording.'));
    }
  }, [audio, status.duration, start, duration]);

  useEffect(() => {
    if (time >= duration && status.playing) audio.pause();
  }, [audio, duration, time, status.playing]);

  function seek(target: number) {
    setError('');
    return audio.seekTo(Math.max(0, Math.min(target, duration)))
      .catch(() => setError('Couldn’t seek in this track.'));
  }

  async function toggle() {
    if (status.playing) return audio.pause();
    if (time >= duration || status.didJustFinish) await seek(0);
    audio.play();
  }

  if (watching) return <>
    <Original uri={watching} />
    <Label style={ui.heading}>{songPlay.title} · Clip</Label>
    <Action label="Back to replay" icon={ChevronLeft} secondary onPress={() => setWatching(undefined)} />
  </>;

  return <View style={{ gap: space.sm }}>
    <View style={[styles.stage, ui.center]}>
      {current ? <CameraVideo key={current.videoId} camera={current} time={time} playing={status.playing} /> :
        <View style={[ui.center, { gap: space.sm }]}>
          <AudioLines color={color.accent} size={36} />
          <Label style={ui.small}>No camera covers this moment.</Label>
          {next && <Button onPress={() => seek(next.songStartS)}>
            <Label style={{ color: color.accent }}>Jump to {timestamp(next.songStartS)}</Label>
          </Button>}
        </View>}
    </View>
    <View style={ui.between}>
      <View style={{ flex: 1 }}>
        <Label style={ui.heading}>{songPlay.title}</Label>
        <Label style={ui.small}>{songPlay.artist}</Label>
      </View>
      <View style={ui.row}>
        <Button accessibilityLabel="Back 10 seconds" onPress={() => seek(time - 10)}>
          <RotateCcw color={color.text} size={20} />
        </Button>
        <Button accessibilityLabel={status.playing ? 'Pause' : 'Play'} onPress={toggle}
          style={{ backgroundColor: color.accent, width: 52, height: 52 }}>
          {status.playing ? <Pause color={color.bg} fill={color.bg} /> : <Play color={color.bg} fill={color.bg} />}
        </Button>
        <Button accessibilityLabel="Forward 10 seconds" onPress={() => seek(time + 10)}>
          <RotateCw color={color.text} size={20} />
        </Button>
      </View>
    </View>
    <View style={ui.row}>
      <Label style={[ui.small, ui.number]}>{timestamp(time)}</Label>
      <Button accessibilityRole="adjustable" accessibilityLabel="Song position"
        accessibilityValue={{ min: 0, max: Math.floor(duration), now: Math.floor(time) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => seek(time + (e.nativeEvent.actionName === 'increment' ? 10 : -10))}
        style={{ flex: 1 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}
        onPress={e => { if (width) seek(duration * e.nativeEvent.locationX / width); }}>
        <View pointerEvents="none" style={styles.track}>
          <View style={{ height: '100%', width: `${100 * time / duration}%`, backgroundColor: color.accent }} />
        </View>
      </Button>
      <Label style={[ui.small, ui.number]}>{timestamp(duration)}</Label>
    </View>
    {status.error ? <Button onPress={() => audio.replace(songPlay.audioUrl)}>
      <Label accessibilityRole="alert" style={{ color: color.sponsor }}>Studio track unavailable. Try again</Label>
    </Button> : !!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    {!!available.length && <View style={[ui.row, { flexWrap: 'wrap' }]}>
      {available.map(c => {
        const active = c === current;
        const tint = active ? color.accent : color.text;
        return <Button key={c.videoId} onPress={() => setSelected(c.videoId)}
          accessibilityState={{ selected: active }} style={[ui.row, styles.angle, active && { borderColor: tint }]}>
          <Camera size={17} color={tint} />
          <Label style={{ color: tint, fontFamily: fonts.medium }}>@{c.username}</Label>
        </Button>;
      })}
    </View>}
    <ClipAction songPlayId={songPlay.id} onWatch={url => {
      audio.pause();
      setWatching(url);
    }} />
  </View>;
}

const styles = StyleSheet.create({
  stage: { aspectRatio: 16 / 9, backgroundColor: color.surface, overflow: 'hidden', borderRadius: radius.md },
  track: { height: 6, width: '100%', overflow: 'hidden', borderRadius: radius.pill, backgroundColor: color.border },
  angle: { paddingHorizontal: space.lg, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
});
