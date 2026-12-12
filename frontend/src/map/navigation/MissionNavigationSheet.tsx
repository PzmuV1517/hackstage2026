import { router } from 'expo-router';
import { View } from 'react-native';
import { CheckCircle2, ChevronRight, Crosshair, Flag, Footprints, Pause, Upload } from 'lucide-react-native';
import Animated, { FadeIn, ZoomIn, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { Press, glass } from '../../components/AnimatedTabs';
import { Label } from '../../components/UI';
import { color, fonts, ui } from '../../theme';
import { clock, date } from '../../utils/time';
import { simulationSpeed, status, walkingEstimate } from './RouteCalculator';
import type { Navigation } from './useMissionNavigation';

const small = { fontSize: 11, color: '#c4c2cf' };
const button = { ...glass, height: 37, flex: 1 };
const action = { fontFamily: fonts.medium, fontSize: 12 };

export function MissionNavigationSheet({ nav, at, compact, expanded, start, recenter, close }: {
  nav: Navigation; at: string; compact: boolean; expanded: boolean; start: () => void;
  recenter: () => void; close: () => void;
}) {
  const pin = nav.mission!;
  const { mission } = pin;
  const { route, trip, demo, metresPerUnit, message } = nav;
  const available = status(pin, at);
  const arrived = trip?.arrived;
  const total = ((trip?.previous ?? 0) + (route?.length ?? 0)) * (metresPerUnit ?? 0);
  const { left, minutes, metres } = walkingEstimate((route?.length ?? 0) - (trip?.travel ?? 0), metresPerUnit ?? 0);
  const fraction = total ? (total - left) / total : arrived ? 1 : 0;
  const progress = useAnimatedStyle(() => ({ width: withTiming(100 * fraction + '%', { duration: 345 }) }));
  return <View style={{ gap: 7 }}>
    <View style={ui.row}>
      {arrived ? <Animated.View entering={ZoomIn.springify()}><CheckCircle2 size={20} color={color.accent} /></Animated.View>
        : <Flag size={17} color="#d89bff" />}
      <Press accessibilityLabel={'View mission · ' + pin.name} style={[ui.row, { flex: 1, minHeight: 28 }]}
        onPress={() => router.navigate({ pathname: '/missions/detail', params: { missionId: mission.id, from: 'map' } })}>
        <Label numberOfLines={compact ? 1 : 2} style={{ flex: 1, fontFamily: fonts.heading, letterSpacing: -0.3, fontSize: 15 }}>
          {arrived ? 'You’ve arrived' : pin.name}
        </Label>
        <ChevronRight size={17} color={color.vip} />
      </Press>
      {compact && route && !trip && <Press onPress={start}
        style={{ borderRadius: 16, paddingHorizontal: 10, height: 27, backgroundColor: color.accent }}>
        <Label style={[action, { color: color.bg }]}>Start</Label>
      </Press>}
      {trip && !arrived && <Press accessibilityLabel="Recenter on position" onPress={recenter}
        style={[glass, { height: 29, width: 29 }]}>
        <Crosshair size={16} color={nav.following ? '#6cb4ff' : color.text} />
      </Press>}
    </View>
    {arrived && !compact && <Label style={action}>{pin.name}</Label>}
    {!compact && <Label style={small} numberOfLines={2}>
      {available} · {pin.location ?? 'Mission area'} · {date(mission.startsAt)} · {clock(mission.startsAt)} – {clock(mission.endsAt)}
    </Label>}
    {route && !arrived && <View style={[ui.row, { gap: 5 }]}>
      <Footprints size={15} color="#79b8ff" />
      <Animated.Text key={minutes} entering={FadeIn.duration(200)} style={[action, ui.number, { color: color.text }]}>
        {minutes} min {trip ? 'left' : 'walking'} · {metres} m
      </Animated.Text>
      <Label style={[small, ui.number]}>{trip ? 'of ' + Math.ceil(total) + ' m · ' + Math.round(fraction * 100) + '%' : '· Via public paths'}</Label>
    </View>}
    {message && !compact ? <Label accessibilityLiveRegion="polite" style={[small, { color: '#9dcfff' }]}>{message}</Label> : null}
    {!compact && <>
      {trip && route && !arrived && <View style={{ height: 4, borderRadius: 3, backgroundColor: '#393948', overflow: 'hidden' }}>
        <Animated.View style={[{ height: 4, backgroundColor: '#419dff' }, progress]} />
      </View>}
      {arrived ? <View style={ui.row}>
        <Press style={button} onPress={close}><Label style={action}>Done</Label></Press>
        <Press style={[button, ui.row, { backgroundColor: color.accent }]} onPress={() =>
          router.navigate({ pathname: '/missions/submit', params: { missionId: mission.id, from: 'map' } })}>
          <Upload color={color.bg} size={15} /><Label style={[action, { color: color.bg }]}>Upload video</Label>
        </Press>
      </View> : trip ? <View style={ui.row}>
        {demo && <Press disabled={nav.deviated} accessibilityLabel={trip.walking ? 'Pause walk' : 'Simulate walk'}
          style={[button, ui.row, { backgroundColor: '#173a66', opacity: nav.deviated ? 0.6 : 1 }]} onPress={nav.toggleWalking}>
          {trip.walking && <Pause size={13} color={color.text} />}
          <Label style={action}>{trip.walking ? 'Pause' : 'Simulate walk'} · {simulationSpeed}×</Label>
        </Press>}
        <Press style={button} onPress={nav.end}><Label style={action}>End navigation</Label></Press>
      </View> : available === 'Available' ? <Press disabled={!route} onPress={start}
        style={{ borderRadius: 20, height: 37, backgroundColor: route ? color.accent : color.chart }}>
        <Label style={[action, { color: route ? color.bg : color.text }]}>Start navigation</Label>
      </Press> : <Press style={[glass, { height: 36 }]} onPress={() => router.navigate('/missions')}>
        <Label style={action}>View missions</Label>
      </Press>}
      {expanded && <Label style={[ui.small, { lineHeight: 20 }]}>
        {demo ? 'Demo Location simulates GPS and uses an estimated scale. Long-press a walkway to move. A detour pauses the simulated walk and updates the route. ' : ''}
        Reaching the destination does not complete the mission. Upload a qualifying recording for validation.
      </Label>}
      {!expanded && demo && !trip && route && <Label style={[small, { textAlign: 'center' }]}>
        Long-press a walkway to move your demo position.
      </Label>}
      {!expanded && arrived && <Label style={small}>Upload a qualifying video to submit the mission.</Label>}
    </>}
  </View>;
}
