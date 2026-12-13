import { router } from 'expo-router';
import { View } from 'react-native';
import { ChevronRight, Flag, Upload } from 'lucide-react-native';
import { Press, glass } from '../../components/AnimatedTabs';
import { Label } from '../../components/UI';
import { color, fonts, ui } from '../../theme';
import { clock, date } from '../../utils/time';
import { missionStatus, type MissionPin } from './RouteCalculator';

const small = { fontSize: 11, color: '#c4c2cf' };
const button = { ...glass, height: 39, flex: 1 };
const action = { fontFamily: fonts.medium, fontSize: 12 };

function state(pin: MissionPin, at: string) {
  const { mission } = pin;
  const status = missionStatus(mission, at);
  if (status !== 'Available') return status;
  if (mission.review === 'pending') return 'In review';
  const minutes = Math.ceil((Date.parse(mission.endsAt) - Date.parse(at)) / 60000);
  return 'Available · ' + (minutes >= 60 ? Math.floor(minutes / 60) + ' h ' : '') + minutes % 60 + ' min left';
}

export function MissionList({ pins, at, choose }: { pins: MissionPin[]; at: string; choose: (pin: MissionPin) => void }) {
  if (!pins.length) return <Label style={ui.small}>No map missions available.</Label>;
  return <View style={{ gap: 6 }}>
    {pins.map(pin => <Press key={pin.id} style={[ui.row, { minHeight: 48 }]} onPress={() => choose(pin)}>
      <Flag size={16} color="#d89bff" />
      <View style={{ flex: 1, gap: 3 }}>
        <Label style={action}>{pin.name}</Label>
        <Label style={small}>{state(pin, at)}</Label>
      </View>
      <ChevronRight size={17} color={color.vip} />
    </Press>)}
  </View>;
}

export function MissionNavigationSheet({ pin, at, connected, compact, expanded }: {
  pin: MissionPin; at: string; connected: boolean; compact: boolean; expanded: boolean;
}) {
  const { mission } = pin;
  const available = missionStatus(mission, at) === 'Available' && mission.review !== 'pending';
  const params = { missionId: mission.id, from: 'map' };
  const details = () => router.navigate({ pathname: '/missions/detail', params });
  return <View style={{ gap: 8 }}>
    <Press accessibilityLabel={'View mission · ' + pin.name} style={[ui.row, { minHeight: 25 }]} onPress={details}>
      <Flag size={17} color="#d89bff" />
      <Label numberOfLines={compact ? 1 : 2} style={{ flex: 1, fontFamily: fonts.heading, letterSpacing: -0.3, fontSize: 15 }}>
        {pin.name}
      </Label>
      <ChevronRight size={17} color={color.vip} />
    </Press>
    <View style={ui.between}>
      <Label accessibilityLiveRegion="polite" style={action}>{state(pin, at)}</Label>
      {mission.points != null && <Label style={[action, { color: color.accent }]}>{mission.points} credits</Label>}
    </View>
    {!compact && <>
      <Label style={small}>{pin.location ?? 'Mission area'} · {date(mission.startsAt)} {clock(mission.startsAt)} – {
        mission.startsAt.slice(0, 10) !== mission.endsAt.slice(0, 10) && date(mission.endsAt) + ' '}{clock(mission.endsAt)}</Label>
      {available && <Label style={[small, { color: '#9dcfff' }]}>
        {!connected ? 'No connected walkway to this mission.' : pin.poiId === 'stage-main'
          ? 'Route preview ends at the Main Stage plaza.' : 'Route preview from your demo position'}
      </Label>}
      <View style={ui.row}>
        <Press style={button} onPress={details}><Label style={action}>Mission details</Label></Press>
        {available && <Press style={[button, ui.row, { backgroundColor: color.accent }]} onPress={() =>
          router.navigate({ pathname: '/missions/submit', params })}>
          <Upload color={color.bg} size={15} /><Label style={[action, { color: color.bg }]}>Upload video</Label>
        </Press>}
      </View>
      {expanded && mission.instructions && <Label style={ui.small}>{mission.instructions}</Label>}
      {expanded && <Label style={ui.small}>Submit an eligible recording for validation. The route is illustrative.</Label>}
    </>}
  </View>;
}
