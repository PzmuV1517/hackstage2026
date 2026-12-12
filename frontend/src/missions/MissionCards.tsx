import { useRef } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { Check, Flag, MapPin, Navigation, PersonWalking } from 'lucide-react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { DEMO_MODE } from '../api';
import { Press, tick } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { clock, date } from '../utils/time';
import { styles } from './styles';
import type { MissionItem } from './useMissions';

type Props = { item: MissionItem };
export type OpenDetails = (id: string, y: number, height: number) => void;

export function MissionCover({ item, expanded = false }: Props & { expanded?: boolean }) {
  const available = item.status === 'Available';
  return <View style={[styles.image, expanded && { aspectRatio: 2.04 }]}>
    <Image source={item.image} resizeMode="cover" style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
    <View style={[ui.row, styles.badge, { position: 'absolute', top: 13, left: 15, gap: 6,
      backgroundColor: available ? '#902bd6e8' : '#17151ff0', borderWidth: 1,
      borderColor: available ? '#ce81ff' : color.rim }]}>
      <Flag size={12} color={color.text} strokeWidth={2.2} />
      <Label style={[styles.badgeText, { fontSize: 11 }]}>{item.status.toUpperCase()}</Label>
    </View>
  </View>;
}

export function Destination({ item }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 410;
  const { estimate, location } = item;
  const detail = { fontSize: compact ? 12 : 13, color: '#dbdaeb', letterSpacing: -0.1 };
  return <View style={[ui.row, { flexWrap: 'wrap', columnGap: width < 390 ? 7 : compact ? 9 : 13, rowGap: 6 }]}>
    <View style={[ui.row, { gap: 5, maxWidth: '100%' }]}>
      <MapPin size={16} color="#c5c4db" />
      <Label style={[detail, { flexShrink: 1 }]}>{location}</Label>
    </View>
    {!!estimate && <>
      {width >= 390 && fontScale <= 1 && <View style={[styles.divider, { height: 15, marginVertical: 0, alignSelf: 'center' }]} />}
      <View style={[ui.row, { gap: 5 }]}>
        <PersonWalking size={17} color="#c5c4db" />
        <Label style={detail}>{estimate.minutes} min · {estimate.metres} m</Label>
      </View>
      <View style={{ borderColor: '#65647a', backgroundColor: '#272733', borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 }}>
        <Label style={{ fontSize: 10, color: '#cecadf' }}>Demo estimate</Label>
      </View>
    </>}
  </View>;
}

export function MissionDirectionsButton({ item, close }: Props & { close?: () => void }) {
  if (item.status !== 'Available') return null;
  if (!item.estimate) return <Label style={styles.body}>{DEMO_MODE
    ? 'No connected route from this demo location.' : 'Directions are unavailable until the festival map is calibrated.'}</Label>;
  return <Press accessibilityLabel="Get directions" style={[ui.row, ui.control, { backgroundColor: color.accent }]}
    onPress={() => {
      tick();
      close?.();
      router.navigate({ pathname: '/map', params: { missionId: item.mission.id, demoLocation: '1' } });
    }}>
    <Navigation size={20} color={color.bg} strokeWidth={2.3} />
    <Label style={[styles.action, { color: color.bg }]}>Get directions</Label>
  </Press>;
}

function CompletedMissionCard({ item }: Props) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const compact = width < 410;
  return <View style={[ui.row, { padding: compact ? 10 : 12, gap: compact ? 10 : 13 }]}>
    <Animated.View entering={reduced ? undefined : ZoomIn.springify().damping(16)} style={[ui.center, { width: 23, height: 23, borderRadius: 12, backgroundColor: color.accent }]}>
      <Check color={color.bg} size={16} strokeWidth={3} />
    </Animated.View>
    <Image source={item.image} style={{ width: width < 360 ? 51 : compact ? 72 : 80,
      height: width < 360 ? 42 : compact ? 54 : 60, borderRadius: 11 }} />
    <View style={styles.divider} />
    <View style={{ flex: 1, gap: 6 }}>
      <Label style={{ fontFamily: fonts.heading, fontSize: compact ? 14 : 15, lineHeight: compact ? 16 : 18, letterSpacing: -0.3 }}>
        {item.mission.title}
      </Label>
      <View style={[styles.badge, { backgroundColor: '#303038', paddingHorizontal: 13 }]}>
        <Label style={[styles.badgeText, { color: '#bdbdce' }]}>COMPLETED</Label>
      </View>
    </View>
  </View>;
}

export function MissionCard({ item, open }: Props & { open: OpenDetails }) {
  const card = useRef<React.ComponentRef<typeof View>>(null);
  const { mission, status } = item;
  const { width } = useWindowDimensions();
  const available = status === 'Available';
  return <View ref={card} collapsable={false} style={styles.surface}>
    <Press accessibilityLabel={status + ' · ' + mission.title} accessibilityHint="Open mission details"
      style={{ alignItems: 'stretch' }} pressedScale={0.98}
      onPress={() => card.current?.measureInWindow((_, y, __, height) => open(mission.id, y, height))}>
      {mission.completed ? <CompletedMissionCard item={item} /> : <>
        <MissionCover item={item} />
        <View style={{ gap: width < 410 ? 7 : 9, paddingHorizontal: width < 410 ? 13 : 16, paddingTop: 9, paddingBottom: 11 }}>
          <Label style={[styles.title, { maxWidth: '86%' }, width < 410 && { fontSize: 20, lineHeight: 22 }]}>{mission.title.replaceAll('-', '‑')}</Label>
          <Destination item={item} />
          {!available && <Label style={styles.body}>{date(mission.startsAt)} · {clock(mission.startsAt)} – {clock(mission.endsAt)}</Label>}
        </View>
      </>}
    </Press>
    {available && <View style={{ paddingHorizontal: 10, paddingBottom: 12 }}><MissionDirectionsButton item={item} /></View>}
  </View>;
}
