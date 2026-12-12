import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import Animated, { FadeIn, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { AudioLines, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Video } from 'lucide-react-native';
import { Button, Label } from '../components/UI';
import { Press } from '../components/AnimatedTabs';
import { color, radius, space, ui } from '../theme';
import { media, timestamp } from './Media';
import { covers, limit, type Angle } from './montage';

function CameraVideo({ camera, time, playing, measured }: {
  camera: Angle; time: number; playing: boolean; measured: (id: string, duration: number) => void;
}) {
  const video = useVideoPlayer(camera.url, player => {
    player.muted = true;
    player.audioMixingMode = 'mixWithOthers';
  });
  const initialSeek = useRef(true);
  const { status } = useEvent(video, 'statusChange', { status: video.status });
  useEffect(() => {
    if (status === 'readyToPlay' && video.duration > 0) measured(camera.videoId, video.duration);
  }, [status, camera.videoId, measured, video]);
  useEffect(() => {
    if (status !== 'readyToPlay') return;
    const target = camera.videoStartS + (time - camera.songStartS);
    if (initialSeek.current || Math.abs(video.currentTime - target) > (playing ? 0.35 : 0.05)) {
      video.currentTime = Math.max(0, target);
      initialSeek.current = false;
    }
    if (playing && !video.playing) video.play();
    if (!playing && video.playing) video.pause();
  }, [time, playing, camera, status, video]);

  if (status === 'error') return <Label style={media.sub}>This angle couldn’t load.</Label>;
  return <VideoView style={{ width: '100%', height: '100%' }} player={video} nativeControls={false}
    contentFit="contain" surfaceType="textureView" playsInline />;
}

export function Stage({ current, time, playing, next, seek, measured }: {
  current?: Angle; next?: Angle; time: number; playing: boolean; seek: (s: number) => void;
  measured: (id: string, duration: number) => void;
}) {
  const still = useReducedMotion();
  return <View style={[styles.stage, ui.center]}>
    {current ? <>
      <Animated.View key={current.videoId} style={[StyleSheet.absoluteFill, ui.center]}
        entering={still ? undefined : FadeIn.duration(185)} exiting={still ? undefined : FadeOut.duration(160)}>
        <CameraVideo camera={current} time={time} playing={playing} measured={measured} />
      </Animated.View>
      <View style={[media.badge, ui.row, { position: 'absolute', top: 10, left: 10, maxWidth: '90%' }]}>
        <Video size={15} color={color.accent} /><Label numberOfLines={1} style={{ fontSize: 12, flexShrink: 1 }}>@{current.username}</Label>
      </View>
    </> : <View style={[ui.center, { gap: space.sm }]}>
      <AudioLines color={color.accent} size={34} />
      <Label style={ui.small}>No camera covers this moment.</Label>
      {next && <Button onPress={() => seek(next.songStartS)}>
        <Label style={{ color: color.accent }}>Jump to {timestamp(next.songStartS)}</Label>
      </Button>}
    </View>}
  </View>;
}

// Decode the real master where the browser and the media host permit it.
// Other platforms show recording coverage instead of a simulated waveform.
export function usePeaks(url: string) {
  const [peaks, set] = useState<number[]>([]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof AudioContext === 'undefined') return;
    const controller = new AbortController();
    async function read() {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok || Number(response.headers.get('content-length')) > 24000000) return;
      const buffer = await response.arrayBuffer();
      if (controller.signal.aborted || buffer.byteLength > 24000000) return;
      const context = new AudioContext();
      try {
        const audio = await context.decodeAudioData(buffer);
        if (controller.signal.aborted) return;
        const samples = audio.getChannelData(0);
        const bins = Array.from({ length: Math.ceil(audio.duration * 10) }, (_, n) => {
          let peak = 0;
          for (let i = Math.floor(n * audio.sampleRate / 10); i < (n + 1) * audio.sampleRate / 10 && i < samples.length; i += 16) {
            peak = Math.max(peak, Math.abs(samples[i]));
          }
          return peak;
        });
        set(bins);
      } finally { void context.close(); }
    }
    void read().catch(() => {});
    return () => controller.abort();
  }, [url]);
  return peaks;
}

export function Wave({ duration, time, at, angles, peaks, seek, label }: {
  duration: number; time: number; at: (t: number) => number; angles: Angle[]; peaks: number[];
  seek: (s: number) => void; label: string;
}) {
  const [width, setWidth] = useState(0);
  const count = Math.max(1, Math.floor(width / 5));
  const display = (s: number) => label === 'Montage position' ? timestamp(s) + '.' + Math.floor(s * 10) % 10 : timestamp(s);
  function scrub(e: GestureResponderEvent) {
    if (width) seek(limit(e.nativeEvent.locationX / width, 0, 1) * duration);
  }
  return <View style={{ gap: space.xs }}>
    <View style={ui.between}>
      <Label style={[ui.small, ui.number, { color: color.text }]}>{display(time)}</Label>
      <Label style={{ fontSize: 11, color: color.secondary }}>{peaks.length ? 'Reference audio' : 'Recording coverage'}</Label>
      <Label style={[ui.small, ui.number]}>{display(duration)}</Label>
    </View>
    <View accessibilityRole="adjustable" accessibilityLabel={label} accessible focusable
      aria-valuemin={0} aria-valuemax={duration} aria-valuenow={time} aria-valuetext={display(time)}
      accessibilityValue={{ min: 0, max: duration, now: time, text: display(time) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => seek(time + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true} onResponderGrant={scrub} onResponderMove={scrub}
      style={[ui.row, { height: 44, gap: 0, justifyContent: 'space-between', ...touchStyle }]}>
      {Array.from({ length: count }, (_, i) => {
        const t = duration * (i + 0.5) / count;
        const source = at(t);
        const v = peaks.length ? (peaks[Math.floor(source * 10)] ?? 0) :
          angles.filter(a => covers(a, source)).length / Math.max(angles.length, 1);
        return <View pointerEvents="none" key={i} style={{ width: 3, borderRadius: 2, height: 4 + 30 * Math.sqrt(v),
          backgroundColor: t < time ? color.accent : color.muted }} />;
      })}
      <View pointerEvents="none" style={[styles.cursor, { left: (duration ? limit(time / duration, 0, 1) * 99.5 : 0) + '%' as `${number}%` }]} />
    </View>
  </View>;
}

export function Controls({ playing, toggle, skip, previous, next }: {
  playing: boolean; toggle: () => void; skip: (offset: number) => void; previous?: () => void; next?: () => void;
}) {
  return <View style={[ui.between, { alignSelf: 'center', width: '100%', maxWidth: 350 }]}>
    <Button accessibilityLabel="Previous" disabled={!previous} onPress={previous}>
      <SkipBack size={20} color={previous ? color.text : color.muted} /></Button>
    <Button accessibilityLabel="Back 10 seconds" onPress={() => skip(-10)}>
      <RotateCcw color={color.text} size={21} /><Label style={styles.ten}>10</Label></Button>
    <Press accessibilityLabel={playing ? 'Pause' : 'Play'} onPress={toggle}
      style={[media.glow, media.round, { width: 54, height: 54 }]}>
      {playing ? <Pause color={color.bg} fill={color.bg} /> : <Play color={color.bg} fill={color.bg} />}
    </Press>
    <Button accessibilityLabel="Forward 10 seconds" onPress={() => skip(10)}>
      <RotateCw color={color.text} size={21} /><Label style={styles.ten}>10</Label></Button>
    <Button accessibilityLabel="Next" disabled={!next} onPress={next}>
      <SkipForward size={20} color={next ? color.text : color.muted} /></Button>
  </View>;
}

export const touchStyle = Platform.OS === 'web' ? { touchAction: 'none' } : {};

const styles = StyleSheet.create({
  stage: { aspectRatio: 16 / 9, backgroundColor: color.surface, overflow: 'hidden', borderRadius: radius.lg },
  ten: { position: 'absolute', fontSize: 8, top: 18 },
  cursor: { position: 'absolute', height: 40, width: 2, backgroundColor: color.accent, borderRadius: 2 },
});
