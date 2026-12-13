import { Redirect, Slot, router, usePathname } from 'expo-router';
import { Workspace } from '../../src/operations/Surface';
import { Platform, View } from 'react-native';
import { Button, Label, Wordmark } from '../../src/components/UI';
import { useAccount } from '../../src/player/account';
import { color, space, ui } from '../../src/theme';
import { useStore } from '../../src/missions/store/useStore';

export default function OrganizerLayout() {
  const { data, error } = useStore();
  const account = useAccount();
  const path = usePathname();
  if (!account) return null;
  if (!account.user) return <Redirect href="/profile" />;
  const rewards = path === '/organizer/rewards';
  if (rewards && !data && !error) return null;
  if (rewards ? !data || data.role === 'attendee' : account.user.role === 'user') return <Redirect href="/profile" />;
  const admin = account.user.role === 'admin';
  if (!admin && path === '/organizer/inference') return <Redirect href="/organizer" />;
  if (Platform.OS === 'web' && account.user.role !== 'user') {
    return <Workspace key={account.user.id} user={account.user}><Slot /></Workspace>;
  }
  return <View style={ui.fill}>
    <View style={[ui.between, { padding: space.lg }]}>
      <Wordmark compact />
      <View style={[ui.row, { flexShrink: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }]}>
        {data && data.role !== 'attendee' && <Button onPress={() => router.navigate('/organizer/rewards')}>
          <Label style={{ color: color.accent }}>Rewards</Label>
        </Button>}
        {account.user.role !== 'user' && <Button onPress={() => router.navigate('/organizer')}><Label style={{ color: color.accent }}>Dashboard</Label></Button>}
        {admin && <Button onPress={() => router.navigate('/organizer/inference')}><Label style={{ color: color.accent }}>Inference debug</Label></Button>}
        <Button onPress={() => router.navigate('/map')}><Label style={{ color: color.accent }}>Festival map</Label></Button>
      </View>
    </View>
    <View style={[ui.line, ui.fill]}><Slot /></View>
  </View>;
}
