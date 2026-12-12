import { ScrollView } from 'react-native';
import { MissionCard } from '../../../src/components/MissionCard';
import { currentUserId, getFestival, getMissions, USE_MOCKS } from '../../../src/api';
import { Label, Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { space, ui } from '../../../src/theme';

async function loadMissions() {
  if (!currentUserId) throw new Error('Set EXPO_PUBLIC_USER_ID to load live missions.');
  const [{ items }, festival] = await Promise.all([getMissions(currentUserId), getFestival()]);
  return { items, sites: [...festival.stages, ...festival.places] };
}

export default function Missions() {
  const result = useResource(loadMissions);
  if (!result.data) return <Pending {...result} />;
  const { sites, items } = result.data;
  return <ScrollView contentContainerStyle={{ alignSelf: 'center', width: '100%', maxWidth: 760, padding: space.lg, gap: space.lg }}>
    <Label accessibilityRole="header" style={ui.title}>Missions</Label>
    {USE_MOCKS && <Label style={ui.small}>Demo missions · Festival local time</Label>}
    {!items.length && <Label>No missions available.</Label>}
    {items.map(m => {
      const site = sites.find(p => p.x === m.x && p.y === m.y);
      return <MissionCard key={m.id} mission={m} location={site?.name ?? `Map (${m.x}, ${m.y})`} />;
    })}
  </ScrollView>;
}
