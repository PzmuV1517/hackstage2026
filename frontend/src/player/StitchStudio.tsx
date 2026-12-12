import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import type { AudioPlayer, AudioStatus } from 'expo-audio';
import { Plus, Sparkles } from 'lucide-react-native';
import type { ClipEdit } from '../../../contract/types';
import { Press } from '../components/AnimatedTabs';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { ClipAction } from './ClipAction';
import { EditableTimeline } from './EditableTimeline';
import { media, Still, timestamp } from './Media';
import { Controls, Stage, Wave } from './Playback';
import { endOf, fragment, length, limit, locate, total, type Angle, type Fragment } from './montage';

type Props = {
  active: boolean; angles: Angle[]; current?: Angle; songPlayId: string; audio: AudioPlayer; status: AudioStatus;
  peaks: number[]; measured: (id: string, duration: number) => void; onWatch: (url: string) => void; top: () => void;
};

function Export({ list, songPlayId, onWatch, aspectRatio, setAspect, watermark, setWatermark }:
  Pick<Props, 'songPlayId' | 'onWatch'> & Pick<ClipEdit, 'aspectRatio' | 'watermark'> & {
    list: Fragment[]; setAspect: (ratio: ClipEdit['aspectRatio']) => void; setWatermark: (enabled: boolean) => void;
  }) {
  const edit = { aspectRatio, watermark, shots: list.map(p => ({
    videoId: p.source.videoId, songStartS: p.start, durationS: length(p),
  })) };
  const names = Array.from(new Set(list.map(p => '@' + p.source.username))).join(', ');
  return <View style={media.dark}>
    <View style={ui.between}><Label style={ui.heading}>Export</Label><Label style={media.eyebrow}>MP4</Label></View>
    <View style={[ui.row, { flexWrap: 'wrap', gap: 5 }]}>
      {(['original', '9:16', '16:9', '1:1'] as const).map(format =>
        <Button key={format} accessibilityState={{ selected: format === aspectRatio }} onPress={() => setAspect(format)}
          style={{ flex: format === 'original' ? 1.45 : 1, backgroundColor: format === aspectRatio ? color.accent : color.border }}>
          <Label style={{ fontSize: 13, fontFamily: fonts.medium, color: format === aspectRatio ? color.bg : color.text }}>
            {format === 'original' ? 'Original' : format}
          </Label>
        </Button>)}
    </View>
    <Button accessibilityRole="switch" accessibilityState={{ checked: watermark }} accessibilityLabel="Crowdly watermark"
      onPress={() => setWatermark(!watermark)} style={[ui.between, { minHeight: 44 }]}>
      <Label>Crowdly watermark</Label>
      <View pointerEvents="none" aria-hidden>
        <Switch value={watermark} trackColor={{ true: color.accent, false: color.border }} thumbColor={color.silver} />
      </View>
    </Button>
    {!!names && <Label style={ui.small}>Credits · {names}</Label>}
    <ClipAction key={JSON.stringify(edit)} songPlayId={songPlayId} onWatch={onWatch} edit={edit}
      label={'Create my clip · ' + Number(total(list).toFixed(2)) + 's'} />
  </View>;
}

export function StitchStudio({ active, angles, current, songPlayId, audio, status, peaks, measured, onWatch, top }: Props) {
  const [list, setList] = useState<Fragment[]>([]);
  const [aspectRatio, setAspect] = useState<ClipEdit['aspectRatio']>('original');
  const [watermark, setWatermark] = useState(false);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<number>();
  const sequence = useRef(0);
  const nextId = useRef(0);
  const part = list[index];
  const duration = total(list);
  const time = pending ?? audio.currentTime;
  const offset = total(list.slice(0, index));
  const position = part ? offset + limit(time - part.start, 0, length(part)) : 0;
  const source = part?.source ?? current ?? angles[0];

  async function jump(i: number, at: number) {
    const id = ++sequence.current;
    setIndex(i);
    setPending(at);
    try { await audio.seekTo(at); }
    catch { setError('Couldn’t seek in the studio track.'); audio.pause(); }
    finally { if (id === sequence.current) setPending(undefined); }
  }

  useEffect(() => {
    if (!active || !part || !status.playing || pending !== undefined || time < part.end - 0.001) return;
    const next = list[index + 1];
    if (!next) { audio.pause(); return; }
    if (Math.abs(next.start - part.end) < 0.001) setIndex(index + 1);
    else void jump(index + 1, next.start);
  }, [time, status.playing, active, part, index, audio, list, pending]);

  // A decoder may report a shorter original than the sync entry.
  useEffect(() => {
    if (!active || !list.length) return;
    const revised = list.flatMap(p => {
      const match = angles.find(a => a.videoId === p.source.videoId && a.songStartS === p.source.songStartS);
      if (!match) return [];
      const end = Math.min(endOf(match), p.end);
      return end - p.start >= 0.25 ? [{ ...p, source: match, end }] : [];
    });
    if (revised.length !== list.length || revised.some((p, i) => p.end !== list[i].end || p.source !== list[i].source)) {
      setList(revised);
      setIndex(Math.max(0, Math.min(index, revised.length - 1)));
    }
  }, [angles, list, active, index]);

  if (!active) return null;
  function update(parts: Fragment[], i: number, atEnd = false) {
    audio.pause();
    setError('');
    setList(parts);
    const target = parts[i];
    if (target) void jump(i, atEnd ? target.end - 0.04 : target.start);
    else setIndex(0);
  }
  function add(angle: Angle) {
    const at = list.at(-1)?.end ?? time;
    const p = fragment(++nextId.current, list, angle, at);
    if (!p) return setError('Choose a longer source or trim your montage. The limit is 24 cuts and 120 seconds.');
    update([...list, p], list.length);
  }
  function scrub(t: number) {
    const hit = locate(list, limit(t, 0, duration));
    void jump(hit.index, hit.time);
  }
  async function toggle() {
    if (status.playing) return audio.pause();
    if (!part || !status.isLoaded) return setError('The studio track is unavailable.');
    if (position >= duration - 0.05 || status.didJustFinish) await jump(0, list[0].start);
    else if (time < part.start || time >= part.end) await jump(index, part.start);
    audio.play();
  }
  async function preview() {
    if (!status.isLoaded) return setError('The studio track is unavailable.');
    top();
    await jump(0, list[0].start);
    audio.play();
  }
  return <View style={{ gap: space.lg }}>
    <View style={{ gap: space.xs }}>
      <Label style={ui.title}>Stitch Studio.</Label>
      <Label style={media.sub}>Watch it. Remix it. Relive it.</Label>
    </View>
    <Stage current={source} time={part ? limit(time, part.start, part.end) : Math.max(time, source?.songStartS ?? 0)}
      playing={!!part && status.playing} seek={scrub} measured={measured} />
    {part && <>
      <Wave label="Montage position" duration={duration} time={position} at={t => locate(list, t).time}
        angles={angles} peaks={peaks} seek={scrub} />
      <Controls playing={status.playing} toggle={toggle} skip={s => scrub(position + s)}
        previous={index > 0 ? () => update(list, index - 1) : undefined}
        next={index < list.length - 1 ? () => update(list, index + 1) : undefined} />
    </>}
    <View style={{ gap: space.sm }}>
      <View style={ui.between}><Label style={ui.heading}>Available footage</Label><Label style={ui.small}>{angles.length} recordings</Label></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md }}>
        {angles.map((a, i) => <Press key={a.videoId + ':' + a.songStartS} onPress={() => add(a)}
          accessibilityLabel={'Add angle ' + (i + 1) + ' by ' + a.username} style={{ width: 134, gap: 5, alignItems: 'stretch' }}>
          <View style={[media.deck, { height: 100, borderRadius: radius.md }]}>
            <Still source={a.thumb} index={i} />
            <Label style={[media.badge, styles.badge]}>Cam {i + 1}</Label>
            <View style={[media.glow, media.round, { position: 'absolute', right: 6, bottom: 6, minWidth: 38, minHeight: 38 }]}>
              <Plus color={color.bg} size={19} />
            </View>
          </View>
          <Label numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 14 }}>@{a.username}</Label>
          <Label style={ui.small}>{timestamp(a.durationS)} available</Label>
        </Press>)}
      </ScrollView>
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    </View>
    {part ? <>
      <EditableTimeline list={list} index={index} playing={status.playing} select={i => update(list, i)}
        position={position} update={update} />
      <Button onPress={preview} style={{ backgroundColor: color.raised, minHeight: 48 }}>
        <Label style={{ fontFamily: fonts.medium }}>Preview full clip</Label>
      </Button>
    </> : <View style={media.dark}>
      <Label style={ui.heading}>Timeline</Label>
      <Label style={media.sub}>Tap + on a recording to add up to five seconds. Add the same angle again for another cut.</Label>
    </View>}
    <View style={[ui.row, { gap: space.md, opacity: 0.75 }]} accessible accessibilityState={{ disabled: true }}>
      <Sparkles color={color.secondary} size={22} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label style={{ fontFamily: fonts.medium }}>Smart Stitch · Unavailable</Label>
        <Label style={ui.small}>Quality and stability analysis isn’t available for these recordings.</Label>
      </View>
    </View>
    <Export list={list} songPlayId={songPlayId} onWatch={onWatch}
      aspectRatio={aspectRatio} setAspect={setAspect} watermark={watermark} setWatermark={setWatermark} />
  </View>;
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', left: 6, top: 6, fontSize: 11 },
});
