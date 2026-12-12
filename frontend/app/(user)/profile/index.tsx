import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { ArrowUpFromLine, CalendarDays, ChevronDown, ChevronUp, Film, LogOut, Mail } from 'lucide-react-native';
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
  const [details, setDetails] = useState(false);
  const [leaving, setLeaving] = useState(false);
  if (!account) return <Screen title="Profile"><ActivityIndicator color={color.accent} accessibilityLabel="Loading profile" /></Screen>;
  if (!account.user) return <Screen title="Profile"><ProfileForm /></Screen>;
  const { user, previews } = account;
  const initials = user.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  async function leave() {
    setLeaving(true);
    setError('');
    setDetails(false);
    try { await signOut(); }
    catch { setError('Couldn’t sign out. Check your connection and try again.'); }
    finally { setLeaving(false); }
  }
  return <Screen title="Profile" action={<Button accessibilityLabel="Sign out" style={ui.row}
    disabled={leaving} onPress={leave}>
    <LogOut size={18} color={color.secondary} /><Label style={ui.small}>Sign out</Label>
  </Button>}>
    <View style={ui.panel}>
      <View style={[ui.row, { gap: space.lg }]}>
        <View style={[ui.center, { width: 64, height: 64, borderRadius: 32, backgroundColor: color.accent }]}>
          <Label style={[ui.heading, { color: color.bg, fontSize: 24 }]}>{initials}</Label>
        </View>
        <View style={{ flex: 1, gap: space.xs }}>
          <Label style={ui.heading}>{user.name}</Label>
          <Label style={{ color: color.secondary }}>@{user.username}</Label>
        </View>
      </View>
      <View style={ui.line}>
        <Button style={ui.between} onPress={() => setDetails(!details)} accessibilityState={{ expanded: details }}>
          <Label>Account details</Label>
          {details ? <ChevronUp size={18} color={color.secondary} /> : <ChevronDown size={18} color={color.secondary} />}
        </Button>
        {details && <View style={{ gap: space.md, paddingVertical: space.sm }}>
          <View style={ui.row}><Mail size={18} color={color.secondary} />
            <Label style={{ flex: 1 }}>{user.email}</Label></View>
          <View style={ui.row}><CalendarDays size={18} color={color.secondary} />
            <Label>Birthday · {user.birthday.split('-').reverse().join('/')}</Label></View>
        </View>}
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
