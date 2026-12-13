import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { ArrowUpRight, AudioLines, BadgeCheck, ChartNoAxesColumnIncreasing, ChevronRight,
  Music, Play, Video, type LucideIcon } from 'lucide-react-native';
import { getVideo } from '../api';
import { AnimatedTabs, glass, Press } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { useResource } from '../hooks/useResource';
import { color, fonts, ui } from '../theme';
import { clock, date } from '../utils/time';
import type { Pin, Recording } from './CoordinateAdapter';
import type { MapData } from './useMapData';
import { festivalTime } from './festivalTime';
import { VideoCard } from './VideoMarkers';
import type { Choose } from './MapLayers';

const fine = { color: '#c4c2cf', fontSize: 11 };
const heading = { fontFamily: fonts.heading, fontSize: 16, letterSpacing: -0.5 };
type Props = { data: MapData; choose: Choose };

export function Recordings({ data, choose, videos }: Props & { videos: Recording[] }) {
  if (!videos.length) return <Label style={ui.small}>No recordings in this window.</Label>;
  return <View style={{ gap: 7 }}>
    {videos.map(video => {
      const pin = data.pins.find(p => p.kind === 'video' && p.id === video.videoId);
      return <Press key={video.videoId} accessibilityLabel={'Preview ' + video.videoId}
        disabled={!pin} onPress={() => pin && choose(pin)} style={[ui.row, { paddingVertical: 2 }]}>
        <VideoCard video={video} width={53} height={35} />
        <Label style={{ flex: 1, fontSize: 12 }}>{pin?.name ?? video.videoId}</Label>
        {pin && <ChevronRight color={color.secondary} size={15} />}
      </Press>;
    })}
  </View>;
}

function Action({ label, press }: { label: string; press: () => void }) {
  return <Press style={[ui.row, { backgroundColor: color.accent, borderRadius: 19, paddingHorizontal: 14, minHeight: 36 }]} onPress={press}>
    <Label style={{ color: color.bg, fontFamily: fonts.medium, fontSize: 12 }}>{label}</Label>
    <ArrowUpRight size={14} color={color.bg} />
  </Press>;
}

function Preview({ video, data, compact }: { video: Recording; data: MapData; compact: boolean }) {
  const { videoId, songPlayId } = video;
  const details = useResource(useCallback(() => getVideo(videoId), [videoId]));
  const record = details.data?.id === videoId ? details.data : undefined;
  const captured = record?.capturedAt && festivalTime(Date.parse(record.capturedAt), data.at);
  const song = data.shows.flatMap(p => p.setlist).find(s => s.id === songPlayId);
  return <View style={{ gap: 12 }}>
    <View style={ui.row}>
      <VideoCard width={compact ? 60 : 115} height={compact ? 40 : 72} video={video} duration={record?.durationS ?? undefined} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label style={heading}>{song?.title ?? 'Recording'}</Label>
        <Label style={fine}>{[song?.artist, record?.username && '@' + record.username, videoId].filter(Boolean).join(' · ')}</Label>
        {!compact && captured && <Label style={fine}>{date(captured)} · {clock(captured)}</Label>}
      </View>
    </View>
    {!compact && (songPlayId && song ?
      <Action label="Open multicam replay" press={() => router.navigate({ pathname: '/replay', params: { songPlayId, videoId } })} />
      : <Label style={ui.small}>No matched song for multicam replay.</Label>)}
  </View>;
}

function Metric({ Icon, name, value }: { Icon: LucideIcon; name: string; value: number }) {
  return <View style={[glass, ui.row, { flex: 1, height: 48, borderRadius: 11, paddingHorizontal: 8, gap: 7,
    backgroundColor: '#22222b', boxShadow: 'inset 0 0 16px #b780df0d' }]}>
    <Icon color="#e5b4ed" size={17} />
    <View style={{ flexShrink: 1 }}>
      <Label style={[ui.number, heading, { fontSize: 15 }]}>{value}</Label>
      <Label numberOfLines={1} adjustsFontSizeToFit style={[fine, { fontSize: 10 }]}>{name}</Label>
    </View>
  </View>;
}

export function Details({ data, pin, choose, compact, expanded, expand, collection }: Props & {
  pin: Exclude<Pin, { kind: 'mission' }>; compact: boolean; expanded: boolean; expand: () => void; collection: string[];
}) {
  const [tab, setTab] = useState(0);
  if (pin.kind === 'video') {
    const group = data.videos.filter(video => collection.includes(video.videoId));
    if (group.length > 1) return <View style={{ gap: 8 }}>
      <Label style={heading}>{group.length} recordings</Label>
      {!compact && <Recordings data={data} choose={choose} videos={group} />}
    </View>;
    return <Preview data={data} video={pin.video} compact={compact} />;
  }
  if (pin.kind !== 'stage' && pin.kind !== 'music') return <View style={{ gap: 6 }}>
    <Label style={heading}>{pin.name}</Label>
    <Label style={ui.small}>{pin.note}{pin.officialCode && ' · ' + pin.officialCode} · Beach, Please! 2026</Label>
  </View>;

  const shows = data.shows.filter(p => p.stageId === pin.stageId);
  const time = Date.parse(data.at);
  const featured = shows.find(p => Date.parse(p.startsAt) <= time && time < Date.parse(p.endsAt))
    ?? shows.find(p => Date.parse(p.startsAt) > time) ?? shows.at(-1);
  const songs = shows.flatMap(p => p.setlist);
  const videos = data.videos.filter(v => songs.some(s => s.id === v.songPlayId));
  const first = videos[0];
  const preview = first && data.pins.find(p => p.kind === 'video' && p.id === first.videoId);
  const tabs = ['Overview', 'Videos' + (first ? ' (' + videos.length + ')' : ''), 'Schedule', 'Activity', 'Info'];
  function select(index: number) {
    setTab(index);
    if (index && !expanded) expand();
  }
  return <View style={{ gap: 10 }}>
    <View style={[ui.row, { gap: 11 }]}>
      {preview && <Press accessibilityLabel="Preview stage recording" onPress={() => choose(preview)}>
        <VideoCard video={first} width={compact ? 60 : 93} height={compact ? 39 : 61} />
      </Press>}
      <View style={{ flex: 1, gap: 3 }}>
        <View style={[ui.row, { gap: 5 }]}>
          <Label numberOfLines={1} adjustsFontSizeToFit style={[heading, { flexShrink: 1 }]}>{pin.name}</Label>
          <BadgeCheck color={color.accent} fill={color.accent} stroke={color.bg} size={16} />
        </View>
        <Label style={fine}>{pin.note} · {pin.officialCode}</Label>
        {!compact && featured && <Press onPress={() => select(2)}
          style={[glass, ui.row, { backgroundColor: '#24222c', borderRadius: 8, paddingVertical: 3, paddingHorizontal: 6 }]}>
          <AudioLines color="#ff8bab" size={13} />
          <Label numberOfLines={1} style={[fine, { flex: 1, color: color.text }]}>{featured.artist} · {clock(featured.startsAt)}</Label>
          <ChevronRight color={color.text} size={12} />
        </Press>}
      </View>
    </View>
    {!compact && <>
      <AnimatedTabs mode="details" tabs={tabs.map(label => ({ label }))} index={tab} select={select} />
      {(tab === 0 || tab === 3) && (shows.length ? <View style={ui.row}>
        <Metric Icon={Video} value={videos.length} name="Recordings" />
        <Metric Icon={ChartNoAxesColumnIncreasing} value={new Set(videos.map(v => v.songPlayId)).size} name="Matched songs" />
        <Metric Icon={Music} value={songs.length} name="Setlist" />
      </View> : <Label style={ui.small}>No stage recordings or schedule supplied.</Label>)}
      {tab === 3 && <Label style={ui.small}>Recording activity counts accepted videos linked to this stage’s setlist in the map window.</Label>}
      {(tab === 1 || (expanded && tab === 0)) && <Recordings data={data} choose={choose} videos={videos} />}
      {(tab === 2 || (expanded && tab === 0)) && <>
        <Label style={heading}>Schedule</Label>
        {!shows.length && <Label style={ui.small}>No schedule available for this stage.</Label>}
        {shows.map(show => <View key={show.id} style={{ gap: 5 }}>
          <Label style={ui.small}>{show.artist} · {date(show.startsAt)} · {clock(show.startsAt)} – {clock(show.endsAt)}</Label>
          {show.setlist.map(s => <View key={s.id} style={ui.row}>
            <Play size={11} color={color.vip} /><Label style={fine}>{clock(s.startsAt)} · {s.title}</Label>
          </View>)}
        </View>)}
      </>}
      {tab === 4 && <Label style={ui.small}>Beach, Please! 2026 · NIBIRU, Costinești · 8 – 12 July{'\n'}
        {pin.note} · {pin.officialCode} on the festival plan. Locations are approximate.</Label>}
    </>}
  </View>;
}
