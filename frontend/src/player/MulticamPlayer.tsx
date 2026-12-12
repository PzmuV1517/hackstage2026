import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Check, ChevronLeft, Clapperboard, Scissors, Video } from 'lucide-react-native';
import type { Multicam } from '../../../contract/types';
import { getPerformances, getVideo, USE_MOCKS } from '../api';
import { Button, Label } from '../components/UI';
import { Press, spring } from '../components/AnimatedTabs';
import { useResource } from '../hooks/useResource';
import { color, fonts, radius, space, ui } from '../theme';
import { ClipAction } from './ClipAction';
import { media, Pill, Rise, Still, timestamp } from './Media';
import { covers, limit, type Angle } from './montage';
import { Original } from './Original';
import { Controls, Stage, usePeaks, Wave } from './Playback';
import { StitchStudio } from './StitchStudio';
import { useAccount } from './account';

function Modes({ studio, choose }: { studio: boolean; choose: (value: boolean) => void }) {
  const width = useSharedValue(0);
  const position = useSharedValue(0);
  useEffect(() => { position.value = withSpring(Number(studio), spring); }, [studio]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: width.value * position.value / 2 }] }));
  return <View style={styles.tabs}>
    <View style={{ flexDirection: 'row' }} onLayout={e => { width.value = e.nativeEvent.layout.width; }}>
      <Animated.View style={[styles.highlight, slide]} />
      {['Watch', 'Stitch Together'].map((label, i) => {
        const selected = studio === (i === 1);
        const Icon = i ? Scissors : Video;
        const tint = selected ? color.bg : color.secondary;
        return <Button key={label} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }}
          style={[ui.row, { flex: 1, gap: 5 }]} onPress={() => choose(i === 1)}>
          <Icon color={tint} size={16} /><Label style={{ color: tint, fontFamily: fonts.medium, fontSize: 13 }}>{label}</Label>
        </Button>;
      })}
    </View>
  </View>;
}

type Props = { data: Multicam; videoId?: string; start?: number; top: () => void };
const identity = (s: number) => s;

export function MulticamPlayer({ data: { songPlay, cameras }, videoId, start, top }: Props) {
  const audio = useAudioPlayer(songPlay.audioUrl, { updateInterval: 60 });
  const focused = useIsFocused();
  useEffect(() => { if (!focused) audio.pause(); }, [focused, audio]);
  const status = useAudioPlayerStatus(audio);
  const peaks = usePeaks(songPlay.audioUrl);
  const [selected, setSelected] = useState(videoId);
  const [watching, setWatching] = useState<string>();
  const user = useAccount()?.user;
  useEffect(() => { if (!user) setWatching(undefined); }, [user]);
  const [studio, setStudio] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState<Record<string, { thumb?: string | null; duration?: number }>>({});
  const positioned = useRef(false);
  const watchTime = useRef(0);
  const duration = Math.min(songPlay.durationS, status.duration || songPlay.durationS);
  // Web timeupdate events are sparse and may skip backward seeks entirely.
  const [, refreshClock] = useReducer(n => n + 1, 0);
  useEffect(() => {
    if (Platform.OS !== 'web' || !status.playing) return;
    const timer = setInterval(refreshClock, 65);
    return () => clearInterval(timer);
  }, [status.playing]);
  const time = Math.min(audio.currentTime, duration);
  const shows = useResource(getPerformances);
  const songs = shows.data?.items.find(s => s.id === songPlay.performanceId)?.setlist ?? [];
  const order = songs.findIndex(s => s.id === songPlay.id);
  const measured = useCallback((id: string, value: number) => {
    if (!Number.isFinite(value)) return;
    setInfo(old => old[id]?.duration === value ? old : { ...old, [id]: { ...old[id], duration: value } });
  }, []);

  useEffect(() => {
    if (USE_MOCKS) return;
    let active = true;
    for (const id of new Set(cameras.map(c => c.videoId))) {
      getVideo(id).then(v => {
        if (active) setInfo(old => ({ ...old, [id]: { thumb: v.thumbnailUrl, duration: old[id]?.duration ?? v.durationS ?? undefined } }));
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [cameras]);

  const angles = useMemo<Angle[]>(() => cameras.map(c => ({
    ...c, thumb: info[c.videoId]?.thumb,
    durationS: Math.min(c.durationS, duration - c.songStartS, (info[c.videoId]?.duration ?? Infinity) - c.videoStartS),
  })).filter(a => a.durationS > 0), [cameras, info, duration]);
  const available = angles.filter(c => covers(c, time));
  const current = available.find(c => c.videoId === selected) ?? available[0];
  const next = angles.filter(c => c.songStartS > time).sort((a, b) => a.songStartS - b.songStartS)[0];

  useEffect(() => {
    if (!positioned.current && status.duration > 0 && start && start > 0 && start < duration) {
      positioned.current = true;
      audio.seekTo(start).then(refreshClock).catch(() => setError('Couldn’t jump to this recording.'));
    }
  }, [audio, status.duration, start, duration]);
  useEffect(() => {
    if (!studio && time >= duration && status.playing) audio.pause();
  }, [audio, duration, time, status.playing, studio]);

  function seek(target: number) {
    setError('');
    return audio.seekTo(limit(target, 0, duration)).then(refreshClock).catch(() => setError('Couldn’t seek in this track.'));
  }
  async function toggle() {
    if (status.playing) return audio.pause();
    if (time >= duration || status.didJustFinish) await seek(0);
    audio.play();
  }
  function changeMode(value: boolean) {
    if (studio === value) return;
    audio.pause();
    if (value) watchTime.current = time;
    else void seek(watchTime.current);
    setStudio(value);
    top();
  }
  function changeSong(i: number) {
    audio.pause();
    router.setParams({ songPlayId: songs[i].id, start: undefined, videoId: undefined });
  }
  function watch(url: string) { audio.pause(); setWatching(url); top(); }

  return <>
    {focused && (watching ? <>
      <Original uri={watching} />
      <Label style={ui.heading}>{songPlay.title} · Clip</Label>
      <Pill label="Back to replay" icon={ChevronLeft} secondary onPress={() => setWatching(undefined)} />
    </> : <Modes studio={studio} choose={changeMode} />)}
    {!watching && (status.error ? <Button onPress={() => audio.replace(songPlay.audioUrl)}>
      <Label accessibilityRole="alert" style={{ color: color.sponsor }}>Studio track unavailable. Try again</Label>
    </Button> : !!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>)}
    {focused && !studio && !watching && <Rise>
      <Stage current={current} time={time} playing={status.playing} next={next} seek={seek} measured={measured} />
      <View style={{ gap: space.xs }}>
        <Label style={[ui.heading, { fontSize: 25 }]}>{songPlay.title}</Label>
        <Label style={media.sub}>{songPlay.artist}</Label>
      </View>
      <Wave label="Song position" duration={duration} time={time} peaks={peaks} angles={angles} at={identity} seek={seek} />
      <Controls playing={status.playing} toggle={toggle} skip={s => seek(time + s)}
        previous={order > 0 ? () => changeSong(order - 1) : undefined}
        next={order >= 0 && order < songs.length - 1 ? () => changeSong(order + 1) : undefined} />
      <View style={{ gap: space.xs }}>
        <Label style={ui.heading}>Choose your angle</Label>
        <Label style={media.sub}>Same moment, different view.</Label>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingVertical: 5 }}>
        {angles.map((a, i) => {
          const active = a === current;
          const ready = covers(a, time);
          return <Press key={a.videoId + ':' + a.songStartS} accessibilityState={{ selected: active, disabled: !ready }}
            accessibilityLabel={'Camera ' + (i + 1) + ' by ' + a.username} disabled={!ready} onPress={() => setSelected(a.videoId)}
            style={[media.deck, styles.angle, active && styles.selected, !ready && { opacity: 0.53 }]}>
            <Still source={a.thumb} index={i} />
            <View style={[StyleSheet.absoluteFill, { justifyContent: 'space-between', padding: 6 }]}>
              <View style={ui.between}>
                <Label style={[media.badge, { fontSize: 10, paddingHorizontal: 6, paddingVertical: 4 }]}>
                  {ready ? 'CAM ' + (i + 1) : time < a.songStartS ? 'From ' + timestamp(a.songStartS) : 'Ended'}
                </Label>
                {active && <View style={[ui.center, { width: 20, height: 20, borderRadius: 10, backgroundColor: color.accent }]}>
                  <Check color={color.bg} size={14} /></View>}
              </View>
              <Label numberOfLines={1} style={[media.badge, { fontFamily: fonts.medium, fontSize: 12, paddingHorizontal: 5 }]}>@{a.username}</Label>
            </View>
          </Press>;
        })}
      </ScrollView>
      <View style={media.dark}>
        <View style={ui.row}><Clapperboard size={21} color={color.accent} /><Label style={ui.heading}>Make it yours.</Label></View>
        <Label style={media.sub}>Turn multiple perspectives into one unforgettable clip.</Label>
        <Pill label="Stitch Together" icon={Scissors} onPress={() => changeMode(true)} />
      </View>
      <ClipAction songPlayId={songPlay.id} onWatch={watch} />
    </Rise>}
    <StitchStudio active={focused && studio && !watching} songPlayId={songPlay.id} current={current} angles={angles}
      measured={measured} audio={audio} status={status} peaks={peaks} onWatch={watch} top={top} />
  </>;
}

const styles = StyleSheet.create({
  tabs: { backgroundColor: color.raised, padding: 4, borderRadius: radius.pill },
  highlight: { position: 'absolute', width: '50%', height: '100%', backgroundColor: color.accent, borderRadius: radius.pill },
  angle: { width: 124, height: 92, borderRadius: radius.md, borderWidth: 2 },
  selected: { borderColor: color.accent, boxShadow: '0px 0px 10px #c5ff3838' },
});
