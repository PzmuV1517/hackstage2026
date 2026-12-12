import { useCallback, useState } from 'react';
import { Image, View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { ArrowUpFromLine, Film, LogOut } from 'lucide-react-native';
import { getUserVideos, USE_MOCKS } from '../../../src/api';
import { Button, Label, Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { signOut, useAccount } from '../../../src/player/account';
import { DemoVideos } from '../../../src/player/DemoVideos';
import { ProfileForm } from '../../../src/player/ProfileForm';
import { Action, Screen } from '../../../src/player/Screen';
import { VideoStatus } from '../../../src/player/VideoStatus';
import { color, radius, space, ui } from '../../../src/theme';
import { clock, date } from '../../../src/utils/time';

function UploadHistory({ userId }: { userId: string }) {
  const result = useResource(useCallback(() => getUserVideos(userId), [userId]));
  if (!result.data) return <Pending {...result} />;
  if (!result.data.items.length) return <Label style={ui.small}>Your first upload will appear here.</Label>;
  return <>{result.data.items.map(video => <View key={video.id} style={[ui.panel, { padding: space.lg }]}>
    <View style={ui.row}>
      {video.thumbnailUrl ? <Image source={{ uri: video.thumbnailUrl }}
        style={{ width: 70, height: 48, borderRadius: radius.sm, backgroundColor: color.raised }} /> :
        <Film size={22} color={color.secondary} />}
      <Label>Uploaded {date(video.uploadedAt)} · {clock(video.uploadedAt)}</Label>
    </View>
    <VideoStatus video={video} />
  </View>)}</>;
}

export default function Profile() {
  const account = useAccount();
  const focused = useIsFocused();
  const [error, setError] = useState('');
  if (!account) return null;
  if (!account.user) return <Screen title="Profile"><ProfileForm /></Screen>;
  const { user, previews } = account;
  return <Screen title="Profile" action={<Button accessibilityLabel="Sign out" style={ui.row}
    onPress={() => signOut().catch(() => setError('Couldn’t sign out. Try again.'))}>
    <LogOut size={18} color={color.secondary} /><Label style={ui.small}>Sign out</Label>
  </Button>}>
    <View style={ui.panel}>
      <View style={[ui.row, { gap: space.lg }]}>
        <View style={[ui.center, { width: 64, height: 64, borderRadius: 32, backgroundColor: color.accent }]}>
          <Label style={[ui.title, { color: color.bg }]}>{user.username[0].toUpperCase()}</Label>
        </View>
        <Label style={[ui.heading, { flexShrink: 1 }]}>@{user.username}</Label>
      </View>
      <Action icon={ArrowUpFromLine} label="Upload video" onPress={() => router.navigate('/upload')} />
    </View>
    {!!error && <Label accessibilityRole="alert">{error}</Label>}
    <Label style={ui.heading}>Your videos</Label>
    {USE_MOCKS ? <>
      <Label style={ui.small}>Demo videos are available until you sign out or reload.</Label>
      <DemoVideos videos={previews} />
    </> : focused && <UploadHistory key={user.id} userId={user.id} />}
  </Screen>;
}
