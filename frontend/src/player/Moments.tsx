import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { Clapperboard, Film, Play, Plus, Scissors, Trash2, Video } from 'lucide-react-native';
import type { LibraryClip, LibraryVideo } from '../../../contract/types';
import { shareReplay, deleteMedia, USE_MOCKS } from '../api';
import { Press, spring } from '../components/AnimatedTabs';
import { Button, Label, Pending } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { date } from '../utils/time';
import { forgetMedia, type Preview } from './account';
import { Delivery } from './ClipAction';
import { media, Pill, Rise, timestamp } from './Media';
import { Original } from './Original';
import { Sheet } from './Sheet';
import { VideoStatus } from './VideoStatus';

type Moment = LibraryVideo | LibraryClip | Preview;

function details(item: Moment) {
  if ('uri' in item) return { title: item.name, date: item.captured, url: item.uri, duration: item.seconds };
  const clip = 'songPlayId' in item;
  const title = clip ? item.festival?.name ?? 'Festival stitch' :
    item.festival?.name ?? (item.status === 'processing' ? 'Processing…' : item.status === 'rejected' ? 'Rejected' : 'Recording');
  const when = clip ? item.createdAt : item.capturedAt;
  const sources = clip && item.sourceCount ? item.sourceCount + (item.sourceCount === 1 ? ' source' : ' sources') : '';
  return { title, date: [when && date(when), sources].filter(Boolean).join(' · '),
    duration: item.durationS, url: item.url, poster: item.thumbnailUrl };
}

function Tabs({ index, choose }: { index: number; choose: (value: number) => void }) {
  const width = useSharedValue(0);
  const position = useSharedValue(index);
  const still = useReducedMotion();
  useEffect(() => { position.value = still ? index : withSpring(index, spring); }, [index, still]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: width.value * position.value / 2 }] }));
  return <View style={styles.tabs}>
    <View style={{ flexDirection: 'row' }} onLayout={e => { width.value = e.nativeEvent.layout.width; }}>
      <Animated.View style={[styles.highlight, slide]} />
      {['Your videos', 'Your stitches'].map((label, i) => {
        const selected = index === i;
        const Icon = i ? Scissors : Video;
        const tint = selected ? color.bg : color.secondary;
        return <Button key={label} accessibilityRole="tab" accessibilityLabel={label} aria-selected={selected} accessibilityState={{ selected }}
          style={[ui.row, { flex: 1, gap: 5 }]} onPress={() => choose(i)}>
          <Icon color={tint} size={16} /><Label style={{ color: tint, fontFamily: fonts.medium, fontSize: 13 }}>{label}</Label>
        </Button>;
      })}
    </View>
  </View>;
}

function Empty({ stitches }: { stitches: boolean }) {
  const Icon = stitches ? Clapperboard : Film;
  return <Rise>
    <View style={[ui.center, styles.empty]}>
      <View style={styles.icon}><Icon size={24} color={color.accent} /></View>
      <Label style={ui.heading}>{stitches ? 'Make your first stitch' : 'Your story starts here'}</Label>
      <Label style={[media.sub, { textAlign: 'center', maxWidth: 295 }]}>{stitches ?
        'Combine different perspectives into your own festival edit.' : 'Add a recording and be part of the festival replay.'}</Label>
      <Button style={[ui.row, styles.cta]} onPress={() => router.navigate(stitches ? '/replay' : '/upload')}>
        {stitches ? <Play size={16} color={color.accent} /> : <Plus size={18} color={color.accent} />}
        <Label style={{ color: color.accent, fontFamily: fonts.medium }}>{stitches ? 'Explore replay' : 'Add your angle'}</Label>
      </Button>
    </View>
  </Rise>;
}

// Only local previews and legacy media without a poster need a paused first frame.
function FirstFrame({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, instance => { instance.muted = true; });
  return <VideoView style={StyleSheet.absoluteFill} player={player} nativeControls={false} contentFit="cover"
    surfaceType="textureView" playsInline pointerEvents="none" />;
}

function Tile({ item, index, select }: { item: Moment; index: number; select: () => void }) {
  const [failed, fail] = useState(false);
  const data = details(item);
  const poster = 'poster' in data && data.poster;
  return <View style={styles.tile}>
    <Rise delay={Math.min(index, 6) * 45}>
      <Press onPress={select} accessibilityLabel={'Play ' + data.title + (data.date ? ', ' + data.date : '')}
        style={{ gap: 5, alignItems: 'stretch' }}>
        <View style={styles.poster}>
          <Film size={22} color={color.secondary} />
          {poster && !failed ? <Image source={{ uri: poster }} onError={() => fail(true)}
            style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} /> :
            data.url && <FirstFrame uri={data.url} />}
          <View pointerEvents="none" style={styles.play}><Play size={12} color={color.text} fill={color.text} /></View>
          {data.duration != null && <Label style={styles.duration}>{timestamp(data.duration)}</Label>}
        </View>
        <Label numberOfLines={1} style={{ fontFamily: fonts.medium, fontSize: 12 }}>{data.title}</Label>
        {!!data.date && <Label style={{ fontSize: 11, color: color.secondary }}>{data.date}</Label>}
      </Press>
    </Rise>
  </View>;
}

function Viewer({ item, close, refresh }: { item: Moment; close: () => void; refresh: () => void }) {
  const [confirm, ask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clip = 'songPlayId' in item;
  const { title, url, date } = details(item);
  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      if (!('uri' in item)) await deleteMedia(clip ? 'clips' : 'videos', item.id);
      forgetMedia(item.id, clip);
      close();
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t remove this item. Try again.'); }
    finally { setBusy(false); }
  }
  return <Sheet title={title} close={() => { if (!busy) close(); }}>
    {confirm ? <>
      <Label style={ui.heading}>{clip ? 'Delete this stitch?' : 'Delete this video?'}</Label>
      <Label style={media.sub}>{USE_MOCKS ? 'This removes the preview from this session. Your original stays on your device.' :
        'This cannot be undone. Existing collaborative exports and copies already shared won’t be removed.'}</Label>
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      <Pill label={busy ? 'Deleting…' : 'Confirm deletion'} icon={Trash2} disabled={busy} onPress={remove} />
      <Button disabled={busy} onPress={() => ask(false)}><Label>Cancel</Label></Button>
    </> : <>
      {url && <Original uri={url} />}
      {!!date && <Label style={media.sub}>{date}</Label>}
      {clip && item.url && <>
        <Label style={ui.small}>Share only with permitted viewers. The MP4 link is temporary. Exported clips have no saved editing draft.</Label>
        <Delivery url={item.url} />
      </>}
      {'segments' in item && <VideoStatus video={item} />}
      {'segments' in item && !USE_MOCKS && (item.status === 'accepted' || item.publicReplay) && <>
        <Label style={ui.small}>Public Replay lets guests see your preview, username and map pin. Only share if permitted. Existing signed links expire separately.</Label>
        <Button disabled={busy} onPress={async () => {
          setBusy(true);
          try { await shareReplay(item.id, !item.publicReplay); close(); refresh(); }
          catch (e) { setError(e instanceof Error ? e.message : 'Sharing failed.'); }
          finally { setBusy(false); }
        }}><Label style={{ color: color.accent }}>{item.publicReplay ? 'Remove from public Replay' : 'Allow public Replay'}</Label></Button>
        {!!error && <Label accessibilityRole="alert">{error}</Label>}
      </>}
      {(!('status' in item) || item.status !== 'processing') &&
        <Button style={ui.row} onPress={() => ask(true)}>
          <Trash2 size={17} color={color.sponsor} /><Label style={{ color: color.sponsor }}>{clip ? 'Delete stitch' : 'Delete video'}</Label>
        </Button>}
    </>}
  </Sheet>;
}

export function Moments({ videos, clips, rendering, error, refresh }: {
  videos?: (LibraryVideo | Preview)[]; clips?: LibraryClip[]; rendering: boolean; error?: string; refresh: () => void;
}) {
  const [index, choose] = useState(0);
  const [id, select] = useState<string>();
  const items = index ? clips : videos;
  const selected = items?.find(item => item.id === id);
  return <View style={{ gap: space.md }}>
    <Label accessibilityRole="header" style={[ui.heading, { fontSize: 23 }]}>Your moments</Label>
    <Tabs index={index} choose={choose} />
    {USE_MOCKS && <Label style={ui.small}>{index ? 'Saving stitches requires the live API.' :
      'Demo previews stay here until you reload or sign out. They aren’t uploads.'}</Label>}
    {!!index && rendering && <Label accessibilityLiveRegion="polite" style={media.sub}>Rendering your clip…</Label>}
    {error || !items ? <Pending error={error} retry={refresh} /> : items.length ?
      <View style={styles.grid}>{items.map((item, i) =>
        <Tile key={item.id} index={i} item={item} select={() => select(item.id)} />)}</View> :
      !(index && rendering) && <Empty key={index} stitches={!!index} />}
    {selected && <Viewer item={selected} close={() => select(undefined)} refresh={refresh} />}
  </View>;
}

const styles = StyleSheet.create({
  tabs: { backgroundColor: color.surface, padding: 4, borderRadius: radius.pill, borderWidth: 1, borderColor: color.border },
  highlight: { position: 'absolute', top: 0, bottom: 0, width: '50%', borderRadius: radius.pill, backgroundColor: color.accent },
  empty: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  cta: { paddingHorizontal: space.lg, backgroundColor: color.surface, marginTop: space.xs },
  icon: { ...ui.center, width: 52, height: 52, backgroundColor: '#c5ff3812', borderRadius: 18, transform: [{ rotate: '-8deg' }], marginBottom: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: space.lg },
  tile: { width: '33.333%', paddingHorizontal: space.xs },
  poster: { ...ui.center, backgroundColor: color.raised, borderRadius: radius.md, overflow: 'hidden', aspectRatio: 4 / 5 },
  play: { ...ui.center, position: 'absolute', top: 7, left: 7, backgroundColor: color.scrim, width: 25, height: 25, borderRadius: 14 },
  duration: { ...ui.number, position: 'absolute', bottom: 7, right: 7, backgroundColor: '#000b', paddingVertical: 2,
    paddingHorizontal: 5, borderRadius: 6, color: color.text, fontSize: 11, fontFamily: fonts.medium },
});
