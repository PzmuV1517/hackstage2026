import { Navigator, Redirect, Slot, router, usePathname } from 'expo-router';
import { Workspace } from '../../src/operations/Surface';
import { Platform, View } from 'react-native';
import { Button, Label, Pending, Wordmark } from '../../src/components/UI';
import { OrganizerAccess } from '../../src/operations/OrganizerAccess';
import { useAccount } from '../../src/player/account';
import { color, space, ui } from '../../src/theme';
import type { Profile } from '../../../contract/types';
import { useStore } from '../../src/missions/store/useStore';

const GUEST = { id: '', username: 'organizer', name: 'Organizer', role: 'user' } as Profile;

export default function OrganizerLayout() {
  // Preserve the requested URL through sign-in and session expiry.
  return <Navigator><OrganizerGate /></Navigator>;
}

function OrganizerGate() {
  const { data, error, refresh } = useStore();
  const account = useAccount();
  const path = usePathname();
  if (!account) return null;
  const rewards = path === '/organizer/rewards';
  // Development demo (EXPO_PUBLIC_ORGANIZER_OPEN=1, with ORGANIZER_OPEN=1 on the API): read-only reports without signing in.
  const open = process.env.EXPO_PUBLIC_ORGANIZER_OPEN === '1' && Platform.OS === 'web'
    && !rewards && path !== '/organizer/diagnostics' && path !== '/organizer/inference';
  if (!account.user && open) return <Workspace user={GUEST}><Slot /></Workspace>;
  if (!account.user) return <OrganizerAccess rewards={rewards} />;
  if (rewards && !data) return <Pending error={error} retry={refresh} />;
  // The API decides whether this local web session can read festival reports.
  const preview = open || (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
    && !rewards && path !== '/organizer/diagnostics' && path !== '/organizer/inference');
  const allowed = rewards
    ? data?.role === 'organizer' || data?.role === 'staff'
    : preview || account.user.role === 'admin' || account.user.role === 'moderator';
  if (!allowed) return <OrganizerAccess key={account.user.id} username={account.user.username} rewards={rewards} />;
  const admin = account.user.role === 'admin';
  if (!admin && path === '/organizer/inference') return <Redirect href="/organizer" />;
  if (Platform.OS === 'web' && (preview || account.user.role !== 'user')) {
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
