import { View } from 'react-native';
import { router } from 'expo-router';
import { MapPin } from 'lucide-react-native';
import type { Mission } from '../../../contract/types';
import { Button, Label } from './UI';
import { color, fonts, icon, ui } from '../theme';
import { date, clock, zone } from '../utils/time';

export function MissionCard({ mission, location }: { mission: Mission; location: string }) {
  const { title, completed, startsAt, endsAt } = mission;
  return <View style={ui.panel}>
    <Label style={{ fontFamily: fonts.medium, color: completed ? color.secondary : color.accent }}>
      {completed ? 'Completed' : 'Available'}
    </Label>
    <Label style={ui.heading}>{title}</Label>
    <Label style={[ui.small, ui.number]}>{date(startsAt)} · {clock(startsAt)} – {date(endsAt) !== date(startsAt) && date(endsAt) + ' '}{clock(endsAt)} · {zone(startsAt)}</Label>
    <View style={ui.between}>
      <Label style={[ui.small, { flex: 1 }]}>{location}</Label>
      <Button style={ui.row} onPress={() => router.navigate({ pathname: '/map', params: { missionId: mission.id } })}>
        <MapPin size={icon.sm} color={color.accent} />
        <Label style={{ color: color.accent }}>View on map</Label>
      </Button>
    </View>
  </View>;
}
