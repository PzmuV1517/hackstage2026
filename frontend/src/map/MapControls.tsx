import { useRef, useState } from 'react';
import { Keyboard, ScrollView, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming, ZoomIn } from 'react-native-reanimated';
import { router } from 'expo-router';
import { AudioLines, Bell, Check, ChevronDown, ChevronRight, Compass, Flag, Layers, LocateFixed, MapPin, Minus,
  Navigation, PanelsTopLeft, Play, Plus, Search, Triangle, X, type LucideIcon } from 'lucide-react-native';
import { Svg, Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import { AnimatedTabs, glass, Press } from '../components/AnimatedTabs';
import { Label, Wordmark } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { clock, date } from '../utils/time';
import type { Pin } from './CoordinateAdapter';
import { heatmap } from './MapGeometry';
import { festivalTime } from './festivalTime';
import type { Performance } from '../../../contract/types';

export const filters = [
  { label: 'Explore', Icon: Compass }, { label: 'Stages', Icon: Layers },
  { label: 'Videos', Icon: Play }, { label: 'Missions', Icon: Flag },
];
export const initialLayers = { Heatmap: heatmap.defaultEnabled, Videos: true, Stages: true, Missions: true, Facilities: true };
export type LayersState = typeof initialLayers;
export type Panel = 'edition' | 'layers' | 'search' | undefined;
type Panels = { panel: Panel; open: (p?: Panel) => void };

const shortText = { fontFamily: fonts.medium, fontSize: 12, letterSpacing: -0.25 };
const heading = 'Beach, Please! 2026';
const subtitle = '8 – 12 Jul · Costinești';
const popup = ZoomIn.springify().stiffness(240).damping(24).mass(1.2);
const card = { ...glass, backgroundColor: '#171821fc', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 5 };

function Tool({ label, Icon, action, flat = false }: { label: string; Icon: LucideIcon; action: () => void; flat?: boolean }) {
  return <Press accessibilityLabel={label} onPress={action} style={[!flat && glass, { height: 36, width: 36 }]}>
    <Icon color={color.text} size={18} />
  </Press>;
}

export function Header({ panel, open, filter, change, narrow }: Panels & {
  filter?: number; change?: (index: number) => void; narrow: boolean;
}) {
  return <View style={{ zIndex: 6, paddingTop: 6, marginBottom: change ? -12 : 0, pointerEvents: 'box-none' }}>
    <View style={{ alignSelf: 'center', width: '100%', maxWidth: 650, paddingHorizontal: narrow ? 8 : 15, gap: 9 }}>
      <View style={[ui.between, { gap: narrow ? 5 : 12, paddingHorizontal: 3 }, !change && { minHeight: 44 }]}>
        <Wordmark compact textOnly />
        <Press accessibilityLabel="Choose festival" onPress={() => open(panel === 'edition' ? undefined : 'edition')}
          style={[glass, ui.between, { height: 40, flex: 1, paddingHorizontal: narrow ? 6 : 12, gap: 5, borderRadius: 14 }]}>
          <Triangle size={narrow ? 14 : 17} strokeWidth={4} color={color.accent} style={{ transform: [{ rotate: '180deg' }] }} />
          <View style={{ flex: 1 }}>
            <Label numberOfLines={1} adjustsFontSizeToFit style={[shortText, { fontFamily: fonts.heading, fontSize: narrow ? 10 : 12 }]}>{heading}</Label>
            <Label numberOfLines={1} style={{ color: '#c5c6cf', fontSize: 10 }}>{subtitle}</Label>
          </View>
          <ChevronDown size={16} color={color.text} />
        </Press>
        <View accessible accessibilityLabel="Notifications unavailable" accessibilityState={{ disabled: true }}
          style={[glass, ui.center, { width: 36, height: 36, borderRadius: 12, opacity: 0.56 }]}>
          <Bell size={18} color={color.text} />
        </View>
      </View>
      {change && filter !== undefined && <AnimatedTabs mode="filters" tabs={filters} index={filter} select={change} />}
      {panel === 'edition' && <Animated.View entering={popup} style={[card, { position: 'absolute', top: 45, right: 15, width: 250 }]}>
        <Press onPress={() => open()} style={[ui.between, { height: 54 }]}>
          <View><Label style={shortText}>{heading}</Label><Label style={ui.small}>{subtitle}</Label></View>
          <Check size={17} color={color.accent} />
        </Press>
        <Press style={[ui.row, ui.line, { height: 44 }]} onPress={() => { open(); router.push('/organizer'); }}>
          <PanelsTopLeft size={16} color={color.text} /><Label style={shortText}>Organizer dashboard</Label>
        </Press>
      </Animated.View>}
    </View>
  </View>;
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

type Result = { pin: Pin; label: string; detail: string; at?: string };

function search(pins: Pin[], shows: Performance[], query: string) {
  const term = fold(query);
  const results: Result[] = [];
  if (term) for (const show of shows) {
    const pin = pins.find(p => 'stageId' in p && p.stageId === show.stageId);
    if (!pin) continue;
    const artist = fold(show.artist + ' ' + show.id).includes(term);
    const song = !artist && show.setlist.find(s => fold(s.title).includes(term));
    if (!artist && !song) continue;
    const at = song ? song.startsAt : show.startsAt;
    results.push({ pin, at, label: song ? song.title + ' · ' + show.artist : show.artist,
      detail: date(at) + ' · ' + clock(at) });
  }
  for (const pin of pins) {
    const text = [pin.name, pin.id, pin.kind, 'note' in pin ? pin.note : '', pin.kind === 'activation' ? 'sponsor' : ''];
    if (fold(text.join(' ')).includes(term)) results.push({ pin, label: pin.name, detail: pin.kind });
  }
  return results;
}

export function Discovery({ pins, choose, panel, open, width, maxHeight, shows }: Panels & {
  pins: Pin[]; choose: (pin: Pin, at?: string) => void; width: number; maxHeight: number; shows: Performance[];
}) {
  const [query, setQuery] = useState('');
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const expanded = panel === 'search';
  const searchStyle = useAnimatedStyle(() => ({
    width: withTiming(expanded ? Math.min(width - 26, 410) : 192, { duration: 230 }),
  }));
  const results = expanded ? search(pins, shows, query) : [];
  function close() { Keyboard.dismiss(); open(); setQuery(''); }
  function select({ pin, at }: Result) { close(); choose(pin, at); }
  return <Animated.View style={[{ position: 'absolute', left: 13, top: 28, gap: 5, zIndex: 4 }, searchStyle]}>
    <View style={[ui.row, glass, { height: 34, paddingHorizontal: 10, backgroundColor: '#0e1014f2' }]}>
      <Search color={color.text} size={15} />
      <TextInput ref={input} accessibilityLabel="Search in festival" value={expanded ? query : ''}
        onFocus={() => { setQuery(''); open('search'); }} onChangeText={setQuery}
        onSubmitEditing={() => results[0] && select(results[0])} returnKeyType="search"
        onKeyPress={e => { if (e.nativeEvent.key === 'Escape') close(); }}
        placeholder="Search in festival..." placeholderTextColor="#c6c5ce" selectionColor={color.accent}
        style={{ flex: 1, minWidth: 0, padding: 0, height: 31, fontSize: 11, fontFamily: fonts.body, color: color.text,
          outlineColor: color.accent, outlineWidth: 0 }} />
      <Press accessibilityLabel={expanded ? 'Dismiss search' : 'Open search'} hitSlop={7}
        onPress={() => expanded ? close() : input.current?.focus()}>
        {expanded ? <X size={17} color={color.text} /> : <AudioLines size={16} color={color.text} />}
      </Press>
    </View>
    {expanded && <Animated.View entering={FadeIn.duration(175)} style={[card, { maxHeight }]}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {!results.length && <Label style={[ui.small, { paddingVertical: 12 }]}>No matching festival results</Label>}
        {results.map(result => <Press key={[result.pin.kind, result.pin.id, result.label, result.at].join(':')} accessibilityLabel={'Go to ' + result.label}
          style={[ui.row, { height: 42 }]} onPress={() => select(result)}>
          <MapPin size={15} color={color.accent} />
          <Label numberOfLines={1} style={[shortText, { flex: 1 }]}>{result.label}</Label>
          <Label style={{ color: color.secondary, fontSize: 10 }}>{result.detail}</Label>
          <ChevronRight size={14} color={color.secondary} />
        </Press>)}
      </ScrollView>
    </Animated.View>}
  </Animated.View>;
}

export function Toolbar({ panel, open, layers, toggle, opacity, changeOpacity, zoom, fit, space, locate, overview }: Panels & {
  layers: LayersState; toggle: (key: keyof LayersState) => void; opacity: number; changeOpacity: (n: number) => void;
  zoom: (factor: number) => void; fit: () => void; space: number;
  locate: () => void; overview: boolean;
}) {
  const expanded = panel === 'layers';
  const compact = space < 250 || overview;
  return <>
    <View style={{ position: 'absolute', right: 12, top: 27, zIndex: 3, alignItems: 'flex-end' }}>
      <Tool label="Map layers" action={() => open(expanded ? undefined : 'layers')} Icon={expanded ? X : Layers} />
      {expanded && <Animated.View entering={popup} exiting={FadeOut.duration(140)}
        style={[card, { position: 'absolute', right: 42, top: 0, width: 190, maxHeight: Math.max(100, space - 35) }]}>
        <ScrollView>
          {(Object.keys(layers) as (keyof LayersState)[]).map(name =>
            <Press accessibilityLabel={name === 'Heatmap' ? heatmap.label : name + ' layer'} accessibilityRole="switch" accessibilityState={{ checked: layers[name] }}
              onPress={() => toggle(name)} key={name} style={[ui.between, { height: 36 }]}>
              <Label style={shortText}>{name === 'Heatmap' ? heatmap.label : name === 'Facilities' ? 'Public facilities' : name}</Label>
              <View style={{ width: 29, padding: 3, borderRadius: 20, backgroundColor: layers[name] ? color.accent : color.chart,
                alignItems: layers[name] ? 'flex-end' : 'flex-start' }}>
                <View style={{ height: 11, width: 11, borderRadius: 6, backgroundColor: color.bg }} />
              </View>
            </Press>)}
          <View style={[ui.between, ui.line]}>
            <Tool flat label="Reduce heat opacity" action={() => changeOpacity(Math.max(0.1, opacity - 0.1))} Icon={Minus} />
            <Label style={[shortText, ui.number]}>Heat {Math.round(opacity * 100)}%</Label>
            <Tool flat label="Increase heat opacity" action={() => changeOpacity(Math.min(1, opacity + 0.1))} Icon={Plus} />
          </View>
          <Label style={[ui.small, { fontSize: 10, paddingBottom: 6 }]}>Colors show relative recording activity. Crowd size is unknown.</Label>
        </ScrollView>
      </Animated.View>}
    </View>
    {!expanded && panel !== 'search' && <View style={{ position: 'absolute', right: 12, gap: 7,
      top: overview ? space - 50 : Math.max(74, Math.min(space * 0.46, space - 167)), flexDirection: compact ? 'row' : 'column' }}>
      <View style={[glass, ui.center, { flexDirection: compact ? 'row' : 'column' }]}>
        <Tool flat label="Zoom in" action={() => zoom(1.42)} Icon={Plus} />
        <View style={{ width: compact ? 1 : 22, height: compact ? 22 : 1, backgroundColor: color.rim }} />
        <Tool flat label="Zoom out" action={() => zoom(1 / 1.42)} Icon={Minus} />
      </View>
      <Tool label="Festival overview" action={fit} Icon={Navigation} />
      <Tool label="Locația mea" action={locate} Icon={LocateFixed} />
    </View>}
  </>;
}

export const palette = ['#38daca', '#65ee58', '#f5fa21', '#ff912e', '#ff3850'];
export function Legend({ at, windowS }: { at: string; windowS: number }) {
  const time = (side: number) => festivalTime(Date.parse(at) + side * windowS * 500, at).slice(11, 19);
  return <View style={[ui.row, { gap: 5 }]} pointerEvents="none">
    <Label style={[shortText, { fontSize: 10 }]}>{heatmap.label}</Label>
    <Label style={ui.small}>−</Label>
    <Svg height={6} width={52} accessibilityLabel="Fewer to more recordings">
      <Defs><LinearGradient id="activity">{palette.map((v, i) => <Stop key={v} offset={i / 4} stopColor={v} />)}</LinearGradient></Defs>
      <Rect width={52} height={6} rx={3} fill="url(#activity)" />
    </Svg>
    <Label style={ui.small}>+</Label>
    <Label style={[ui.number, { fontSize: 10 }]}>{time(-1)} – {time(1)}</Label>
  </View>;
}
