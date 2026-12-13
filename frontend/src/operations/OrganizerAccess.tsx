import { useState } from 'react';
import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { LogOut } from 'lucide-react-native';
import { Button, Label, Wordmark } from '../components/UI';
import { signOut } from '../player/account';
import { ProfileForm } from '../player/ProfileForm';
import { Action } from '../player/Screen';
import { color, space, ui } from '../theme';

export function OrganizerAccess({ username, rewards }: { username?: string; rewards?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function switchAccount() {
    setBusy(true);
    setError('');
    try {
      await signOut();
    } catch {
      setError('Could not sign out. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <ScrollView style={ui.fill} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled"
    contentContainerStyle={[ui.center, { flexGrow: 1, padding: space.lg, gap: space.xl }]}>
    <View style={[ui.center, { gap: space.sm }]}>
      <Wordmark textOnly />
      <Label accessibilityRole="header" style={ui.heading}>{rewards ? 'Rewards access' : 'Organizer Dashboard'}</Label>
    </View>
    {username ? <View style={[ui.panel, { width: '100%', maxWidth: 480 }]}>
      <Label>@{username} doesn’t have access to this area. Switch accounts to continue.</Label>
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      <Action icon={LogOut} disabled={busy} onPress={switchAccount}
        label={busy ? 'Signing out…' : 'Sign out and switch accounts'} />
    </View> : <ProfileForm />}
    <Button disabled={busy} onPress={() => router.replace('/map')}><Label style={ui.small}>Festival map</Label></Button>
  </ScrollView>;
}
