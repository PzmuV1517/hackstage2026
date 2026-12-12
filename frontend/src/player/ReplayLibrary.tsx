import { useId, useState } from 'react';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { CalendarDays, Film, Play, Radio, Upload } from 'lucide-react-native';
import type { ReplayMoment } from '../../../contract/types';
import { getFestival, getReplay, USE_MOCKS } from '../api';
import { Press } from '../components/AnimatedTabs';
import { Button, Label, Pending } from '../components/UI';
import { useResource } from '../hooks/useResource';
import { color, fonts, radius, space, ui } from '../theme';
import { clock, date, shift } from '../utils/time';
import { useAccount } from './account';
import { DemoVideos } from './DemoVideos';
import { media, Pill, Rise, Still } from './Media';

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

// A night runs past midnight: anything before 06:00 belongs to the previous festival day.
const festivalDay = (iso: string | null) => iso ? shift(iso, -360).slice(0, 10) : '';

function open(moment: ReplayMoment, videoId?: string) {
  const params = { preview: undefined, original: undefined, songPlayId: undefined, videoId: undefined, start: undefined };
  if (moment.songPlayId) router.navigate({ pathname: '/replay', params: { ...params, songPlayId: moment.songPlayId, videoId } });
  else router.navigate({ pathname: '/replay', params: { ...params, original: videoId ?? moment.videos[0]?.videoId } });
}

function MomentCard({ moment, index }: { moment: ReplayMoment; index: number }) {
  const wide = useWindowDimensions().width > 650;
  const count = moment.videos.length;
  const multicam = !!moment.songPlayId && count > 1;
  const when = moment.startsAt ? clock(moment.startsAt) + (moment.endsAt && clock(moment.endsAt) !== clock(moment.startsAt) ?
    '–' + clock(moment.endsAt) : '') : '';
  return <Rise delay={Math.min(index, 4) * 70}>
    <View style={[media.deck, { height: wide ? 300 : 236 }]}>
      <Still source={moment.videos[0]?.thumbnailUrl} index={index} />
      <Shade />
      <Button onPress={() => open(moment)} accessibilityLabel={'Play ' + moment.title}
        style={[StyleSheet.absoluteFill, { alignItems: 'stretch', justifyContent: 'space-between', padding: space.lg, borderRadius: radius.lg }]}>
        <View style={ui.between}>
          <Label style={[media.eyebrow, { textShadowColor: color.bg, textShadowRadius: 6 }]}>RELIVE THE MOMENT</Label>
          <View style={[ui.row, media.badge, { gap: 5 }]}>
            {multicam ? <Radio size={14} color={color.accent} /> : <Film size={14} color={color.accent} />}
            <Label style={{ fontSize: 12, fontFamily: fonts.medium }}>{multicam ? `Multicam · ${count} angles` :
              count === 1 ? '1 video' : `${count} videos`}</Label>
          </View>
        </View>
        <View style={{ gap: space.xs, paddingRight: 58 }}>
          <Label style={[ui.title, { fontSize: wide ? 38 : 28 }]} numberOfLines={2}>{moment.title}</Label>
          <Label style={{ color: color.silver, fontSize: 13 }}>{[moment.stage, when].filter(Boolean).join(' · ')}</Label>
        </View>
      </Button>
      <Press accessibilityLabel={'Play ' + moment.title} onPress={() => open(moment)}
        style={[media.round, media.glow, { position: 'absolute', right: 16, bottom: 17, width: 52, height: 52 }]}>
        <Play size={21} color={color.bg} fill={color.bg} />
      </Press>
    </View>
    {count > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingTop: space.sm }}>
      {moment.videos.map((v, i) => <Button key={v.videoId} onPress={() => open(moment, v.videoId)} accessibilityLabel={'Angle by @' + v.username}
        style={{ width: 92, gap: 4, alignItems: 'flex-start', paddingHorizontal: 0 }}>
        <View style={[media.deck, { width: 92, height: 64, borderRadius: radius.sm }]}><Still source={v.thumbnailUrl} index={i + 1} /></View>
        <Label numberOfLines={1} style={[ui.small, { maxWidth: 92 }]}>@{v.username}</Label>
      </Button>)}
    </ScrollView>}
  </Rise>;
}

export function ReplayLibrary() {
  const result = useResource(getReplay);
  const festival = useResource(getFestival);
  const [day, selectDay] = useState('');
  const previews = useAccount()?.previews ?? [];
  const moments = result.data?.items ?? [];
  const days = Array.from(new Set(moments.map(m => festivalDay(m.startsAt)).filter(Boolean))).sort().reverse();
  const current = day || days[0];
  const shown = moments.filter(m => !days.length || festivalDay(m.startsAt) === current);
  return <>
    <View style={{ gap: space.sm }}>
      <Label style={[media.sub, { marginTop: -12 }]}>The moments live on.</Label>
      <View style={[ui.row, { marginTop: space.sm }]}>
        <CalendarDays color={color.accent} size={17} />
        <Label style={{ flex: 1, fontFamily: fonts.medium }}>{festival.data?.name ?? 'Festival replay'}</Label>
        {current && <Label style={ui.small}>{date(current)}</Label>}
      </View>
      {days.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {days.map(d => <Button key={d} onPress={() => selectDay(d)} accessibilityState={{ selected: current === d }}
          style={{ paddingHorizontal: space.lg, backgroundColor: d === current ? color.accent : color.raised }}>
          <Label style={{ color: d === current ? color.bg : color.text, fontFamily: fonts.medium }}>{date(d)}</Label>
        </Button>)}
      </ScrollView>}
    </View>
    {!result.data ? <Pending {...result} /> : shown.map((m, i) => <MomentCard key={m.id} moment={m} index={i} />)}
    {result.data && !moments.length && <View style={[ui.panel, ui.center, { gap: space.md }]}>
      <Label style={ui.heading}>No moments yet</Label>
      <Label style={[media.sub, { textAlign: 'center' }]}>Moments appear here as soon as people upload videos from the festival.</Label>
      <Pill label="Upload a video" icon={Upload} onPress={() => router.push('/missions/submit')} />
    </View>}
    {!!previews.length && <View style={{ gap: space.sm }}><Label style={ui.heading}>Your videos</Label><DemoVideos videos={previews} /></View>}
    {USE_MOCKS && <Label style={ui.small}>Multicam demo · Sample playback</Label>}
  </>;
}
