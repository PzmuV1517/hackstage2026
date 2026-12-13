import { memo, useMemo, useRef } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import { AudioLines, Banknote, Bus, Check, ChevronRight, CircleParking, CreditCard, Cross, Crown, CupSoda, DoorOpen,
  Flag, Helicopter, ShoppingBag, Sparkles, Store, Trophy, Utensils, VenusAndMars } from 'lucide-react-native';
import { Label } from '../components/UI';
import { Press, spring } from '../components/AnimatedTabs';
import { color, fonts, ui } from '../theme';
import { W, H, heatmap, userLocation } from './MapGeometry';
import type { Pin } from './CoordinateAdapter';
import type { Camera } from './useMapCamera';
import type { LayersState } from './MapControls';
import { Heatmap } from './Heatmap';
import { VideoCard } from './VideoMarkers';
import { RouteLayer, UserLocationMarker } from './navigation/RouteLayer';
import type { Route } from './navigation/Pathfinding';

export const Ground = memo(function Ground() {
  return <Image source={require('./assets/beach-please-2026-clean.png')} resizeMethod="scale"
    resizeMode="stretch" fadeDuration={0} style={{ width: W, height: H, opacity: 0.78 }} />;
});

const symbols = {
  gate: [DoorOpen, color.gate], vip: [Crown, color.vip], food: [Utensils, color.food], medical: [Cross, '#ffa2b8'],
  wc: [VenusAndMars, '#c6adff'], bar: [CupSoda, '#98d6fc'], atm: [Banknote, color.accent],
  activation: [ShoppingBag, '#ffc4ff'], mission: [Flag, '#d89bff'], stage: [AudioLines, color.accent],
  music: [AudioLines, '#f2a4ff'], experience: [Sparkles, '#f2a4ff'], parking: [CircleParking, '#98d6fc'],
  bus: [Bus, '#98d6fc'], heliport: [Helicopter, '#98d6fc'], sport: [Trophy, color.food],
  shop: [Store, '#ffc4ff'], topup: [CreditCard, color.accent],
} as const;

type Marker = { pin: Pin; width: number; height: number; group: Pin[]; dx: number; above: boolean };
const isStage = (p: Pin) => p.kind === 'stage' || p.kind === 'music';
const shortNames: Record<string, string> = {
  'stage-main': 'Main', 'stage-essence': 'Essence', 'stage-nibiru': 'Nibiru', 'stage-comedy': 'The Fool',
};
const matches = (pin: Pin, other?: Pin) => pin.kind === other?.kind && pin.id === other.id;

function layout(pins: Pin[], step: number, fit: number, selected?: Pin) {
  const scale = fit * step / 2;
  const level = step < 4 ? 0 : step < 9 ? 1 : 2;
  const placed: Marker[] = [];
  const rank = (p: Pin) => matches(p, selected) ? 0 : p.kind === 'stage' ? 1 : p.kind === 'gate' ? 2 :
    p.kind === 'video' ? 3 : p.kind === 'mission' ? 4 : 5 + p.level;
  const sorted = pins.filter(p => matches(p, selected) || !('level' in p) || p.level <= level)
    // Anchor each preview above its topmost recording so the heat stays visible below.
    .sort((a, b) => rank(a) - rank(b) || (a.kind === 'video' && b.kind === 'video' ? a.y - b.y : 0));
  for (const pin of sorted) {
    const video = pin.kind === 'video';
    if (pin.kind === 'mission' && placed.some(m => m.pin.kind === 'mission' &&
      Math.hypot(m.pin.x - pin.x, m.pin.y - pin.y) * scale < 35)) continue;
    const wide = isStage(pin) || (level === 2 && !video && pin.kind !== 'mission');
    const width = video ? 60 : wide ? (level ? 50 + pin.name.length * 5.3 : 32 + (shortNames[pin.id]?.length ?? 1) * 5) : 26;
    const height = video ? 40 : 25;
    const dx = Math.max(-width / 2 + 8, Math.min(width / 2 - 8,
      Math.max(0, width / 2 + 5 - pin.x * scale) - Math.max(0, width / 2 + 5 - (W - pin.x) * scale)));
    const nearby = video && placed.find(m => m.pin.kind === 'video'
      && Math.hypot(m.pin.x - pin.x, m.pin.y - pin.y) * scale < (level === 0 ? 85 : 63));
    if (nearby) { nearby.group.push(pin); continue; }
    const overlaps = (above: boolean) => (
      Math.abs((userLocation.position.x - pin.x) * scale - dx) < width / 2 + 15 &&
      Math.abs((userLocation.position.y - pin.y) * scale - (above ? -1 : 1) * (height / 2 + 8)) < height / 2 + 15
    ) || placed.some(m =>
      Math.abs((m.pin.x - pin.x) * scale + m.dx - dx) < (m.width + width) / 2 + 4 &&
      Math.abs((m.pin.y - pin.y) * scale + (m.above ? -1 : 1) * (m.height / 2 + 8)
        - (above ? -1 : 1) * (height / 2 + 8)) < (m.height + height) / 2 + 5);
    const above = pin.y * scale >= height + 8 && (!overlaps(true) || (pin.kind === 'stage' && overlaps(false)));
    if (!above && overlaps(false) && !matches(pin, selected) && pin.kind !== 'stage' && !video) continue;
    placed.push({ pin, width, height, dx, group: [pin], above });
  }
  return placed;
}

function Symbol({ pin, width, compact, active }: { pin: Exclude<Pin, { kind: 'video' }>; width: number; compact: boolean; active: boolean }) {
  const [Icon, tint] = pin.id === 'stage-comedy' ? symbols.experience : symbols[pin.kind];
  const stage = isStage(pin);
  return <View style={[ui.row, ui.center, { height: 25, width, gap: 4, paddingHorizontal: 4,
    borderRadius: 14, backgroundColor: active ? pin.kind === 'mission' ? '#50208e' : '#222d0df5' : '#0c0c10ee', borderWidth: 1,
    borderColor: active ? pin.kind === 'mission' ? '#eecbff' : color.accent : stage ? '#ffffff98' : tint, boxShadow: '0 2px 6px #0007' }]}>
    <Icon color={tint} size={14} />
    {width > 26 && <Label numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 10, flexShrink: 1, fontFamily: fonts.medium,
      letterSpacing: -0.3 }}>{compact ? shortNames[pin.id] ?? pin.name : pin.name}</Label>}
    {stage && !compact && <ChevronRight color={color.text} size={11} />}
    {pin.kind === 'mission' && pin.mission.completed && <View style={{ position: 'absolute', right: -4, top: -4,
      backgroundColor: color.accent, borderRadius: 7 }}><Check size={12} color={color.bg} /></View>}
  </View>;
}

function MarkerView({ marker, camera, selected, choose }: { marker: Marker; camera: Camera; selected?: Pin; choose: Choose }) {
  const { pin, group, above, dx, width, height } = marker;
  const { x, y, scale } = camera;
  const active = matches(pin, selected);
  const targetWidth = Math.max(44, width);
  const anchorX = targetWidth / 2 - dx;
  const anchorY = 22 + (above ? 1 : -1) * (height / 2 + 8);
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
    style={[{ position: 'absolute', left: -anchorX, top: -anchorY,
      width: targetWidth, height: 44, alignItems: 'center', justifyContent: 'center',
      zIndex: active ? 9 : pin.kind === 'video' ? 4 : isStage(pin) ? 3 : 1 }, position]}>
    <View style={{ position: 'absolute', width: 5, height: 5, left: anchorX - 2.5, top: anchorY - 2.5, backgroundColor: tip,
      borderRadius: 4, boxShadow: active ? '0 0 0 6px ' + tip + '5a' : '0 0 6px #fff9' }} />
    <View style={{ position: 'absolute', left: anchorX - 5, top: anchorY + (above ? -10 : 2), borderLeftWidth: 5,
      borderRightWidth: 5, borderColor: 'transparent', borderTopWidth: 8, borderTopColor: tip,
      transform: [{ rotate: above ? '0deg' : '180deg' }] }} />
    <Animated.View style={emphasis}>
      <Press accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={() => choose(pin, group)}
        style={{ width: targetWidth, height: 44 }}>
        {pin.kind === 'video' ? <VideoCard video={pin.video} count={group.length} active={active} />
          : <Symbol pin={pin} compact={camera.detail.step < 4} width={width} active={active} />}
      </Press>
    </Animated.View>
  </Animated.View>;
}

export type Choose = (pin: Pin, group?: Pin[]) => void;
export function MapLayers({ camera, pins, layers: enabled, filter, opacity, selected, choose, route }: {
  camera: Camera; pins: Pin[]; layers: LayersState; filter: number; opacity: number; selected?: Pin; choose: Choose;
  route?: Route;
}) {
  const { step, column, row } = camera.detail;
  const points = useMemo(() => pins.filter(p => p.kind === 'video'), [pins]);
  const intensity = selected?.kind === 'mission' ? opacity * heatmap.selectedMissionOpacity / heatmap.suggestedOpacity : opacity;
  const markers = useMemo(() => layout(pins.filter(p => {
    if (matches(p, selected)) return true;
    if (isStage(p)) return enabled.Stages && (filter === 0 || filter === 1);
    if (!filter && step * camera.fit / 2 < 0.3) return enabled.Facilities && (p.kind === 'gate' || p.kind === 'parking');
    if (p.kind === 'video') return enabled.Videos && (filter === 0 || filter === 2);
    if (p.kind === 'mission') return enabled.Missions && (filter === 3 || (!filter && step >= 4));
    return enabled.Facilities && !filter;
  }), step, camera.fit, selected), [enabled, filter, pins, step, camera.fit, selected]);
  const offset = useRef({ x: 0, y: 0 });
  const wheel = Platform.OS === 'web' ? {
    onWheel: ({ nativeEvent: e }: { nativeEvent: { clientX: number; clientY: number; deltaY: number } }) => {
      camera.zoom(Math.exp(-e.deltaY * 0.002), e.clientX - offset.current.x, e.clientY - offset.current.y, false);
    },
  } : {};
  const view = useRef<React.ComponentRef<typeof View>>(null);
  return <GestureDetector gesture={camera.gesture}>
    <View ref={view} collapsable={false} style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} {...wheel}
      onLayout={() => view.current?.measureInWindow((x, y) => { offset.current = { x, y }; })}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: W, height: H, transformOrigin: 'top left' }, camera.transform]}>
        <Ground />
        <Heatmap points={points} opacity={enabled.Heatmap ? intensity : 0} />
        {selected?.kind === 'mission' && <RouteLayer pin={selected} route={route} camera={camera} />}
      </Animated.View>
      {markers.map(marker => {
        const { pin } = marker;
        const s = step / 2 * camera.fit;
        const left = column * 100 + pin.x * s, top = row * 100 + pin.y * s;
        const margin = 150 + camera.fit * W / 2;
        if (left < -margin || left > camera.width + margin || top < -margin || top > camera.height + margin) return null;
        return <MarkerView key={pin.kind + ':' + pin.id} marker={marker} camera={camera} selected={selected} choose={choose} />;
      })}
      <UserLocationMarker camera={camera} />
    </View>
  </GestureDetector>;
}
