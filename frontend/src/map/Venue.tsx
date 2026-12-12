import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import {
  AudioLines, Crown, CupSoda, DoorOpen, Flag, Focus, Layers, MapPin, Minus,
  Plus, Utensils, X, type LucideIcon,
} from 'lucide-react-native';
import type { Festival, MapSnapshot, Mission } from '../../../contract/types';
import { Button, Label } from '../components/UI';
import { breakpoint, color, fonts, icon, radius, space, ui } from '../theme';
import { clock } from '../utils/time';
import { USE_MOCKS } from '../api';
import { VideoMarkers } from './VideoMarkers';
import { Schematic } from './Schematic';

const places = {
  stage: [AudioLines, color.accent], vip: [Crown, color.vip], entrance: [DoorOpen, color.gate],
  sponsor: [CupSoda, color.sponsor], food: [Utensils, color.food], other: [MapPin, color.text],
  mission: [Flag, color.accent],
} as const;
type Point = { x: number; y: number };
type Preview = { title: string; detail: string };
function Tool({ Icon, label, action, active }: { Icon: LucideIcon; label: string; action: () => void; active?: boolean }) {
  return <Button accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={action}
    style={{ backgroundColor: active ? color.accent : color.bg }}>
    <Icon color={active ? color.bg : color.text} size={icon.md} />
  </Button>;
}

type Props = { festival: Festival; snapshot: MapSnapshot; mission?: Mission; dismiss: () => void };
export function Venue({ festival, snapshot, mission, dismiss }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [preview, setPreview] = useState<Preview>();
  const [filter, setFilter] = useState('All');
  const [heat, setHeat] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const start = useRef(pan);
  const narrow = size.width < breakpoint.tablet;
  const w = size.width * zoom;
  const inset = narrow ? 58 : 36;
  const height = Math.max(0, size.height - inset - (narrow ? 58 : 32));
  const h = height * zoom;
  const dx = (size.width - w) / 2 + pan.x;
  const dy = inset + (height - h) / 2 + pan.y;
  const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n));
  const drag = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => zoom > 1 && Math.abs(g.dx) + Math.abs(g.dy) > 5,
    onPanResponderGrant: () => { start.current = pan; },
    onPanResponderMove: (_, g) => setPan({
      x: clamp(start.current.x + g.dx, (w - size.width) / 2),
      y: clamp(start.current.y + g.dy, (h - height) / 2),
    }),
  }), [zoom, w, h, height, pan, size]);

  function scale(next: number) {
    setPan({ x: pan.x * (next - 1) / (zoom - 1 || 1), y: pan.y * (next - 1) / (zoom - 1 || 1) });
    setZoom(next);
  }
  function close() {
    setPreview(undefined);
    if (mission) dismiss();
  }
  const pins = [
    ...festival.stages.map(s => ({ ...s, kind: 'stage' as const })),
    ...festival.places,
  ].filter(p => filter === 'All' || (filter === 'Stages' && p.kind === 'stage') || (filter === 'Places' && p.kind !== 'stage'));
  if (mission) {
    const duplicate = pins.findIndex(p => p.x === mission.x && p.y === mission.y);
    if (duplicate >= 0) pins.splice(duplicate, 1);
  }
  const markers = mission ? [...pins, { ...mission, name: 'Mission', kind: 'mission' as const }] : pins;
  const position = (p: Point) => ({ left: dx + p.x * w, top: dy + p.y * h });
  const info = preview ?? (mission && { title: mission.title, detail: `Mission · ${clock(mission.startsAt)} – ${clock(mission.endsAt)}` });
  return <View style={styles.venue} onLayout={e => setSize(e.nativeEvent.layout)} {...drag.panHandlers}>
    <View pointerEvents="none" style={{ position: 'absolute', width: w, height: h, left: dx, top: dy }}>
      <Schematic festival={festival} heat={heat ? snapshot.videos : []} />
    </View>
    {markers.map(p => {
      const [Icon, tint] = places[p.kind];
      const main = p.kind === 'stage' || p.kind === 'mission';
      return <Button key={p.id} accessibilityLabel={p.name} style={[styles.pin, position(p)]}
        onPress={() => setPreview({ title: p.name, detail: p.kind === 'mission' ? mission!.title : `${p.kind.toUpperCase()} · ${festival.name}` })}>
        <View style={[styles.badge, ui.center, { backgroundColor: main ? tint : color.surface, borderColor: tint }]}>
          <Icon color={main ? color.bg : tint} size={main ? 23 : 19} strokeWidth={2.3} />
        </View>
        <View pointerEvents="none" style={[styles.caption, ((narrow && p.kind === 'food') || p.kind === 'vip' || p.kind === 'entrance' || p.kind === 'stage') && { top: -21 }]}>
          <Label style={[styles.name, { fontSize: narrow ? 12 : main ? 16 : 14 }]}>{p.name}</Label>
        </View>
      </Button>;
    })}
    {(filter === 'Videos' || filter === 'All') && <VideoMarkers snapshot={snapshot}
      markers={markers} position={position} w={w} h={h} setPreview={setPreview} />}
    <View style={styles.filters}>
      {['All', 'Stages', 'Videos', 'Places'].map(name => {
        const selected = name === filter;
        return <Button key={name} accessibilityState={{ selected }} onPress={() => { close(); setFilter(name); }}
          style={{ paddingHorizontal: narrow ? 10 : 18, backgroundColor: selected ? color.accent : color.bg }}>
          <Label style={{ color: selected ? color.bg : color.text, fontSize: narrow ? 12 : 14, fontFamily: fonts.medium }}>{name}</Label>
        </Button>;
      })}
    </View>
    <View style={[styles.tools, { top: 12 }]}>
      <Tool label="Toggle heatmap" Icon={Layers} active={heat} action={() => setHeat(!heat)} />
      {zoom > 1 && <Tool label="Reset view" Icon={Focus} action={() => scale(1)} />}
    </View>
    <View style={[styles.tools, { bottom: 14, backgroundColor: color.bg, borderRadius: radius.pill, gap: 0 }]}>
      {zoom < 4 && <Tool label="Zoom in" Icon={Plus} action={() => scale(zoom + 1)} />}
      {zoom > 1 && <Tool label="Zoom out" Icon={Minus} action={() => scale(zoom - 1)} />}
    </View>
    <View style={styles.legend} pointerEvents="none">
      <Label style={styles.note}>Schematic map{USE_MOCKS ? ` · Demo snapshot ${clock(snapshot.at)}` : ''}</Label>
      {!snapshot.videos.length && <Label style={styles.note}>No videos in this window</Label>}
    </View>
    {info && <View style={[ui.between, styles.preview]}>
      <View style={{ flex: 1, gap: space.xs }}>
        <Label style={{ fontFamily: fonts.medium }}>{info.title}</Label>
        <Label style={ui.small}>{info.detail}</Label>
      </View>
      <Tool Icon={X} label="Close preview" action={close} />
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  venue: { flex: 1, overflow: 'hidden', backgroundColor: color.terrain },
  filters: { position: 'absolute', left: 12, top: 12, flexDirection: 'row', gap: 5 },
  tools: { position: 'absolute', right: 12, gap: space.sm },
  pin: { position: 'absolute', width: 44, height: 44, marginLeft: -22, marginTop: -22 },
  badge: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5 },
  caption: { position: 'absolute', top: 44, width: 144, alignItems: 'center' },
  name: { fontFamily: fonts.medium, textShadowColor: color.shadow, textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  legend: { position: 'absolute', bottom: 12, left: 12, gap: 3 },
  note: { color: color.secondary, fontSize: 12, backgroundColor: color.bg, padding: 6, borderRadius: radius.sm },
  preview: { position: 'absolute', left: 12, right: 68, maxWidth: 390, bottom: 12, backgroundColor: color.bg, padding: space.md, borderRadius: radius.md },
});
