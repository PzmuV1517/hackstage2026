import { memo, useMemo, useRef } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import { AudioLines, Banknote, Check, ChevronRight, Cross, Crown, CupSoda, DoorOpen,
  Flag, ShoppingBag, Sparkles, Utensils, VenusAndMars } from 'lucide-react-native';
import { Label } from '../components/UI';
import { Press, spring } from '../components/AnimatedTabs';
import { color, fonts, ui } from '../theme';
import { W, H } from './MapGeometry';
import type { Pin } from './CoordinateAdapter';
import type { Camera } from './useMapCamera';
import type { LayersState } from './MapControls';
import { Heatmap } from './Heatmap';
import { VideoCard } from './VideoMarkers';
import { RouteLayer, UserLocationMarker } from './navigation/RouteLayer';
import type { Navigation } from './navigation/useMissionNavigation';

const layers = [
  require('./assets/terrain.jpg'), require('./assets/paths.png'),
  require('./assets/structures.png'), require('./assets/lighting.png'),
];
export const Ground = memo(function Ground() {
  return <>{layers.map((source, i) => <Image key={i} source={source} resizeMethod="scale"
    resizeMode="stretch" style={[StyleSheet.absoluteFill, { width: W, height: H }]} />)}</>;
});

const symbols = {
  gate: [DoorOpen, color.gate], vip: [Crown, color.vip], food: [Utensils, color.food], medical: [Cross, '#ffa2b8'],
  wc: [VenusAndMars, '#c6adff'], bar: [CupSoda, '#98d6fc'], atm: [Banknote, color.accent],
  activation: [ShoppingBag, '#ffc4ff'], mission: [Flag, '#d89bff'], stage: [AudioLines, color.accent],
  music: [Sparkles, '#f2a4ff'],
} as const;

type Marker = { pin: Pin; width: number; height: number; group: Pin[]; dx: number; above: boolean };
const isStage = (p: Pin) => p.kind === 'stage' || p.kind === 'music';
const shortNames: Record<string, string> = { A: 'Main', B: 'Essence', C: 'Nibiru', D: 'The Fool' };

function layout(pins: Pin[], step: number, fit: number, selected?: Pin) {
  const scale = fit * step / 2;
  const level = step < 4 ? 0 : step < 9 ? 1 : 2;
  const placed: Marker[] = [];
  const rank = (p: Pin) => p.id === selected?.id ? 0 : p.kind === 'stage' ? 1 : p.kind === 'video' ? 2 :
    p.kind === 'mission' ? 3 : 4 + p.level;
  const sorted = pins.filter(p => p.id === selected?.id || !('level' in p) || p.level <= level)
    .sort((a, b) => rank(a) - rank(b));
  for (const pin of sorted) {
    const video = pin.kind === 'video';
    const wide = isStage(pin) && (level || pin.kind === 'stage');
    const width = video ? 60 : wide ? (level ? 43 + pin.name.length * 5.3 : 32 + (shortNames[pin.id]?.length ?? 1) * 5) : 26;
    const height = video ? 40 : 25;
    const dx = Math.max(-width / 2 + 8, Math.min(width / 2 - 8,
      Math.max(0, width / 2 + 5 - pin.x * scale) - Math.max(0, width / 2 + 5 - (W - pin.x) * scale)));
    const nearby = video && placed.find(m => m.pin.kind === 'video'
      && Math.hypot(m.pin.x - pin.x, m.pin.y - pin.y) * scale < (level === 0 ? 85 : 63));
    if (nearby) { nearby.group.push(pin); continue; }
    const overlaps = (above: boolean) => placed.some(m =>
      Math.abs((m.pin.x - pin.x) * scale + m.dx - dx) < (m.width + width) / 2 + 4 &&
      Math.abs((m.pin.y - pin.y) * scale + (m.above ? -1 : 1) * (m.height / 2 + 8)
        - (above ? -1 : 1) * (height / 2 + 8)) < (m.height + height) / 2 + 5);
    const above = !overlaps(true);
    if (!above && overlaps(false) && pin.kind !== 'stage' && !video) continue;
    placed.push({ pin, width, height, dx, group: [pin], above });
  }
  return placed;
}

function Symbol({ pin, width, compact, active }: { pin: Exclude<Pin, { kind: 'video' }>; width: number; compact: boolean; active: boolean }) {
  const [Icon, tint] = pin.id === 'D' ? symbols.music : symbols[pin.kind];
  const stage = isStage(pin);
  return <View style={[ui.row, ui.center, { height: 25, width, gap: 4, paddingHorizontal: 4,
    borderRadius: 14, backgroundColor: active ? pin.kind === 'mission' ? '#50208e' : '#222d0df5' : '#0c0c10ee', borderWidth: 1,
    borderColor: active ? pin.kind === 'mission' ? '#eecbff' : color.accent : stage ? '#ffffff98' : tint, boxShadow: '0 2px 6px #0007' }]}>
    <Icon color={tint} size={14} />
    {stage && <Label numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 10, flexShrink: 1, fontFamily: fonts.medium,
      letterSpacing: -0.3 }}>{compact ? shortNames[pin.id] ?? pin.name : pin.name}</Label>}
    {stage && !compact && <ChevronRight color={color.text} size={11} />}
    {pin.kind === 'mission' && pin.mission.completed && <View style={{ position: 'absolute', right: -4, top: -4,
      backgroundColor: color.accent, borderRadius: 7 }}><Check size={12} color={color.bg} /></View>}
  </View>;
}

function MarkerView({ marker, camera, selected, choose }: { marker: Marker; camera: Camera; selected?: Pin; choose: Choose }) {
  const { pin, group, above, dx, width, height } = marker;
  const { x, y, scale } = camera;
  const active = selected?.id === pin.id;
  const px = pin.x, py = pin.y;
  const position = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value + px * scale.value }, { translateY: y.value + py * scale.value }],
  }));
  const faded = !!selected && !active;
  const emphasis = useAnimatedStyle(() => ({ opacity: withTiming(faded ? 0.73 : 1),
    transform: [{ scale: withSpring(active ? 1.09 : 1, spring) }] }));
  const label = group.length > 1 ? group.length + ' recordings' : pin.name;
  const tip = active ? pin.kind === 'mission' ? '#da9aff' : color.accent : '#f8edf7';
  return <Animated.View entering={FadeIn.duration(175)} exiting={FadeOut.duration(150)}
    style={[{ position: 'absolute', left: dx - width / 2, top: above ? -height - 8 : 8, width, height,
      zIndex: active ? 9 : pin.kind === 'video' ? 4 : isStage(pin) ? 3 : 1 }, position]}>
    <View style={{ position: 'absolute', width: 5, height: 5, left: width / 2 - dx - 2.5, top: (above ? height + 8 : -8) - 2.5, backgroundColor: tip,
      borderRadius: 4, boxShadow: active ? '0 0 0 6px ' + tip + '5a' : '0 0 6px #fff9' }} />
    <View style={{ position: 'absolute', left: width / 2 - dx - 5, top: above ? height - 2 : -6, borderLeftWidth: 5,
      borderRightWidth: 5, borderColor: 'transparent', borderTopWidth: 8, borderTopColor: tip,
      transform: [{ rotate: above ? '0deg' : '180deg' }] }} />
    <Animated.View style={emphasis}>
      <Press accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={() => choose(pin, group)}>
        {pin.kind === 'video' ? <VideoCard video={pin.video} count={group.length} active={active} />
          : <Symbol pin={pin} compact={camera.detail.step < 4} width={width} active={active} />}
      </Press>
    </Animated.View>
  </Animated.View>;
}

export type Choose = (pin: Pin, group?: Pin[]) => void;
export function MapLayers({ camera, pins, layers: enabled, filter, opacity, selected, choose, navigation }: {
  camera: Camera; pins: Pin[]; layers: LayersState; filter: number; opacity: number; selected?: Pin; choose: Choose;
  navigation?: Navigation;
}) {
  const { step, column, row } = camera.detail;
  const points = useMemo(() => pins.filter(p => p.kind === 'video'), [pins]);
  const heat = enabled.Heatmap && (filter === 0 || filter === 2);
  const markers = useMemo(() => layout(pins.filter(p => {
    if (selected?.id === p.id) return true;
    if (isStage(p)) return enabled.Stages && (filter === 0 || filter === 1);
    if (p.kind === 'video') return enabled.Videos && (filter === 0 || filter === 2);
    if (p.kind === 'mission') return enabled.Missions && (filter === 3 || (!filter && step >= 4));
    return enabled.Facilities && !filter;
  }), step, camera.fit, selected), [enabled, filter, pins, step, camera.fit, selected]);
  const offset = useRef({ x: 0, y: 0 });
  const wheel = Platform.OS === 'web' ? {
    onWheel: ({ nativeEvent: e }: { nativeEvent: { clientX: number; clientY: number; deltaY: number } }) => {
      camera.manual();
      camera.zoom(Math.exp(-e.deltaY * 0.002), e.clientX - offset.current.x, e.clientY - offset.current.y, false);
    },
  } : {};
  const view = useRef<React.ComponentRef<typeof View>>(null);
  return <GestureDetector gesture={camera.gesture}>
    <View ref={view} collapsable={false} style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} {...wheel}
      onLayout={() => view.current?.measureInWindow((x, y) => { offset.current = { x, y }; })}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: W, height: H, transformOrigin: 'top left' }, camera.transform]}>
        <Ground />
        <Heatmap points={points} opacity={heat ? opacity : 0} />
        {navigation?.route && <RouteLayer route={navigation.route} camera={camera} travel={navigation.trip?.travel ?? 0} />}
      </Animated.View>
      {navigation?.position && <UserLocationMarker nav={navigation} camera={camera} />}
      {markers.map(marker => {
        const { pin } = marker;
        const s = step / 2 * camera.fit;
        const left = column * 100 + pin.x * s, top = row * 100 + pin.y * s;
        const margin = 150 + camera.fit * W / 2;
        if (left < -margin || left > camera.width + margin || top < -margin || top > camera.height + margin) return null;
        return <MarkerView key={pin.id} marker={marker} camera={camera} selected={selected} choose={choose} />;
      })}
    </View>
  </GestureDetector>;
}
