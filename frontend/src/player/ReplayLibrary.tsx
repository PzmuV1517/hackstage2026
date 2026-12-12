import { useEffect, useId, useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { CalendarDays, ChevronRight, Layers, Play, Radio } from 'lucide-react-native';
import type { Performance, SongPlay } from '../../../contract/types';
import { getFestival, getMulticam, getPerformances, getVideo, USE_MOCKS } from '../api';
import { Press } from '../components/AnimatedTabs';
import { Button, Label, Pending } from '../components/UI';
import { useResource } from '../hooks/useResource';
import { color, fonts, radius, space, ui } from '../theme';
import { clock, date } from '../utils/time';
import { useAccount } from './account';
import { DemoVideos } from './DemoVideos';
import { media, Rise, Still } from './Media';

function Shade() {
  const id = 'shade' + useId().replace(/\W/g, '');
  return <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
    <Defs><LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
      <Stop offset="0" stopColor="#000" stopOpacity={0.45} />
      <Stop offset="0.35" stopColor="#000" stopOpacity={0.02} />
      <Stop offset="1" stopColor="#050507" stopOpacity={0.96} />
    </LinearGradient></Defs>
    <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
  </Svg>;
}

type Summary = { count: number; thumbs: (string | null)[] };
function useCoverage(show: Performance, open: boolean) {
  const [results, set] = useState<Record<string, Summary | null>>({});
  useEffect(() => {
    let active = true;
    const queue = show.setlist.filter(song => !results[song.id]);
    const thumbs = new Map<string, Promise<string | null>>();
    function thumbnail(id: string) {
      if (!thumbs.has(id)) thumbs.set(id, getVideo(id).then(v => v.thumbnailUrl).catch(() => null));
      return thumbs.get(id)!;
    }
    // Bound camera queries on long setlists. Collapsed cards only need the first playable song.
    async function load() {
      while (active && queue.length) {
        const song = queue.shift()!;
        try {
          const data = await getMulticam(song.id);
          const cameras = data.songPlay.id === song.id ? data.cameras : [];
          const ids = Array.from(new Set(cameras.map(c => c.videoId)));
          const count = ids.length;
          const images = USE_MOCKS ? [] : await Promise.all(ids.slice(0, 3).map(thumbnail));
          if (active) set(prev => ({ ...prev, [song.id]: { count, thumbs: images } }));
          if (!open && count) return;
        } catch { if (active) set(prev => ({ ...prev, [song.id]: null })); }
      }
    }
    if (open || !Object.values(results).some(r => r?.count)) {
      void load();
      if (open) void load();
    }
    return () => { active = false; };
  }, [show, open]);
  return results;
}

function songLink(id: string) {
  router.navigate({ pathname: '/replay', params: { songPlayId: id, preview: undefined, original: undefined, videoId: undefined, start: undefined } });
}

function SongRow({ song, summary, index }: { song: SongPlay; summary?: Summary | null; index: number }) {
  const count = summary?.count ?? 0;
  return <Button accessibilityLabel={'Play ' + song.title} onPress={() => songLink(song.id)}
    style={[ui.row, styles.song, index > 0 && ui.line]}>
    <View style={[media.deck, ui.center, { width: 66, height: 54, borderRadius: radius.sm }]}>
      <Still source={summary?.thumbs[0]} index={index + 1} />
      <View style={[ui.center, { width: 27, height: 27, backgroundColor: color.scrim, borderRadius: 16 }]}>
        <Play size={13} color={color.text} fill={color.text} />
      </View>
    </View>
    <View style={{ flex: 1, gap: space.xs }}>
      <Label numberOfLines={1} style={{ fontFamily: fonts.medium }}>{song.title}</Label>
      <Label numberOfLines={1} style={ui.small}>{clock(song.startsAt)} · {summary === null ? 'Check angles' :
        summary === undefined ? 'Checking…' : count ? count + (count === 1 ? ' angle' : ' angles') : 'No angles yet'}</Label>
    </View>
    <View style={{ flexDirection: 'row', paddingLeft: 8 }}>
      {Array.from({ length: Math.min(count, 3) }, (_, i) => <View key={i} style={styles.coin}>
        <Still index={i} source={summary?.thumbs[i]} />
      </View>)}
    </View>
    <ChevronRight color={color.accent} size={19} />
  </Button>;
}

function ShowCard({ show, index, open, toggle }: { show: Performance; index: number; open: boolean; toggle: () => void }) {
  const coverage = useCoverage(show, open);
  const playable = show.setlist.filter(song => coverage[song.id]?.count);
  const hero = playable[0];
  const counted = show.setlist.every(song => coverage[song.id]);
  const multi = playable.some(song => (coverage[song.id]?.count ?? 0) > 1);
  const wide = useWindowDimensions().width > 650;
  return <Rise delay={Math.min(index, 4) * 70}>
    <View style={{ marginTop: 16 }}>
      {[-1, 1].map(side => <View key={side} style={[media.deck, styles.back, { transform: [{ rotate: side * 3 + 'deg' }] }]}>
        <Still index={side === 1 ? 1 : 2} />
      </View>)}
      <View style={[media.deck, { height: wide ? 324 : 254 }]}>
        <Still source={hero && coverage[hero.id]?.thumbs[0]} index={index} />
        <Shade />
        <Button onPress={toggle} accessibilityLabel={'Setlist for ' + show.artist} accessibilityState={{ expanded: open }}
          style={[StyleSheet.absoluteFill, { alignItems: 'stretch', justifyContent: 'space-between', padding: space.lg, borderRadius: radius.lg }]}>
          <View style={ui.between}>
            <Label style={[media.eyebrow, { textShadowColor: color.bg, textShadowRadius: 6 }]}>RELIVE THE MOMENT</Label>
            {multi && <View style={[ui.row, media.badge, { gap: 5 }]}>
              <Radio size={14} color={color.accent} /><Label style={{ fontSize: 12, fontFamily: fonts.medium }}>Multicam</Label>
            </View>}
          </View>
          <View style={{ gap: space.xs, paddingRight: 58 }}>
            <Label style={[ui.title, { fontSize: wide ? 42 : 31 }]} numberOfLines={2}>{show.artist}</Label>
            <Label style={{ color: color.silver, fontSize: 13 }}>{date(show.startsAt)} · {clock(show.startsAt)}  /  {counted ?
              playable.length + ' of ' + show.setlist.length + ' playable' :
              show.setlist.length + (show.setlist.length === 1 ? ' song' : ' songs')}</Label>
          </View>
        </Button>
        <Press accessibilityLabel={'Play ' + show.artist} onPress={() => hero && songLink(hero.id)} disabled={!hero}
          style={[media.round, media.glow, { position: 'absolute', right: 16, bottom: 17, width: 52, height: 52, opacity: hero ? 1 : 0.45 }]}>
          <Play size={21} color={color.bg} fill={color.bg} />
        </Press>
      </View>
    </View>
    {open && <Rise>
      <View style={{ gap: space.xs }}>
        <View style={ui.between}><Label style={ui.heading}>Setlist</Label><Layers size={18} color={color.secondary} /></View>
        {!show.setlist.length && <Label style={ui.small}>No songs published yet.</Label>}
        {show.setlist.map((song, i) => <SongRow key={song.id} song={song} summary={coverage[song.id]} index={i} />)}
      </View>
    </Rise>}
  </Rise>;
}

export function ReplayLibrary() {
  const result = useResource(getPerformances);
  const festival = useResource(getFestival);
  const [day, selectDay] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const previews = useAccount()?.previews ?? [];
  const shows = result.data?.items ?? [];
  const days = Array.from(new Set(shows.map(s => s.startsAt.slice(0, 10)))).sort();
  const current = day || days[0];
  const filtered = shows.filter(s => s.startsAt.startsWith(current));
  const open = expanded ?? filtered[0]?.id;
  return <>
    <View style={{ gap: space.sm }}>
      <Label style={[media.sub, { marginTop: -12 }]}>The moments live on.</Label>
      <View style={[ui.row, { marginTop: space.sm }]}>
        <CalendarDays color={color.accent} size={17} />
        <Label style={{ flex: 1, fontFamily: fonts.medium }}>{festival.data?.name ?? 'Festival replay'}</Label>
        {current && <Label style={ui.small}>{date(current)}</Label>}
      </View>
      {days.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {days.map(d => <Button key={d} onPress={() => { selectDay(d); setExpanded(undefined); }}
          accessibilityState={{ selected: current === d }} style={{ paddingHorizontal: space.lg, backgroundColor: d === current ? color.accent : color.raised }}>
          <Label style={{ color: d === current ? color.bg : color.text, fontFamily: fonts.medium }}>{date(d)}</Label>
        </Button>)}
      </ScrollView>}
    </View>
    {!result.data ? <Pending {...result} /> : filtered.map((show, i) => <ShowCard key={show.id} show={show}
      open={show.id === open} index={i} toggle={() => setExpanded(open === show.id ? '' : show.id)} />)}
    {result.data && !shows.length && <Label style={ui.small}>No performances available yet.</Label>}
    {!!previews.length && <View style={{ gap: space.sm }}><Label style={ui.heading}>Your videos</Label><DemoVideos videos={previews} /></View>}
    {USE_MOCKS && <Label style={ui.small}>Multicam demo · Sample playback</Label>}
  </>;
}

const styles = StyleSheet.create({
  back: { position: 'absolute', top: -8, left: '3%', width: '94%', height: '85%', opacity: 0.65 },
  song: { paddingVertical: space.md, gap: space.md, borderRadius: 0 },
  coin: { width: 23, height: 23, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: color.bg, marginLeft: -9 },
});
