import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { ArrowUpFromLine, Check, Film, Play, Plus, Replace } from 'lucide-react-native';
import type { Video } from '../../../../contract/types';
import { uploadVideo, USE_MOCKS } from '../../../src/api';
import { Button, Label } from '../../../src/components/UI';
import { addPreview, useAccount } from '../../../src/player/account';
import { Original } from '../../../src/player/Original';
import { pickVideo, type Selection } from '../../../src/player/pickVideo';
import { ProfileForm } from '../../../src/player/ProfileForm';
import { Action, Screen } from '../../../src/player/Screen';
import { VideoStatus } from '../../../src/player/VideoStatus';
import { color, radius, space, ui } from '../../../src/theme';

export default function Upload() {
  const account = useAccount();
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  if (!account) return <Screen title="Upload"><ActivityIndicator color={color.accent} accessibilityLabel="Loading profile" /></Screen>;
  if (!account.user) return <Screen title="Upload"><ProfileForm /></Screen>;
  return <UploadForm key={account.user.username} user={account.user} missionId={missionId} />;
}

function UploadForm({ user, missionId }: { user: { id: string; username: string }; missionId?: string }) {
  const focused = useIsFocused();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState<Video>();
  const [previewId, setPreviewId] = useState<string>();

  useEffect(() => () => {
    if (Platform.OS === 'web' && selection) URL.revokeObjectURL(selection.uri);
  }, [selection]);

  async function choose() {
    setError('');
    try {
      const next = await pickVideo();
      if (next) setSelection(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t open your video library.');
    }
  }

  async function submit() {
    if (!selection || busy) return;
    setBusy(true);
    setError('');
    try {
      if (USE_MOCKS) {
        const uri = Platform.OS === 'web' ? URL.createObjectURL(selection.file as File) : selection.uri;
        setPreviewId(addPreview(selection.name, uri));
      } else {
        setUploaded(await uploadVideo(selection.file, missionId));
      }
      setSelection(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <Screen title="Upload" action={<Button onPress={() => router.navigate('/profile')}>
    <Label numberOfLines={1} style={{ maxWidth: 160, color: color.accent }}>@{user.username}</Label>
  </Button>}>
    {uploaded || previewId ? <View style={ui.panel}>
      <View style={ui.row}>
        <Check size={24} color={color.accent} />
        <Label style={ui.heading}>{uploaded ? 'Upload complete' : 'Demo video added'}</Label>
      </View>
      {uploaded && <VideoStatus video={uploaded} />}
      {previewId && <Action label="Replay video" icon={Play} onPress={() =>
        router.navigate({ pathname: '/replay', params: { preview: previewId } })} />}
      <Action label="Add another video" icon={Plus} secondary onPress={() => {
        setUploaded(undefined);
        setPreviewId(undefined);
      }} />
    </View> : <View style={ui.panel}>
      {selection ? <>
        {focused && <Original key={selection.uri} uri={selection.uri} />}
        <View style={ui.between}>
          <Label numberOfLines={1} style={{ flex: 1 }}>{selection.name}</Label>
          <Button style={ui.row} onPress={choose} disabled={busy}>
            <Replace color={color.secondary} size={18} /><Label style={ui.small}>Change</Label>
          </Button>
        </View>
      </> : <Button onPress={choose} style={[ui.center, { padding: space.xl, minHeight: 180, gap: space.md,
        borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.muted }]}>
        <Film size={40} color={color.accent} strokeWidth={1.6} />
        <Label style={ui.heading}>Choose a video</Label>
        <Label style={[ui.small, { textAlign: 'center', maxWidth: 330 }]}>
          Select the original recording to keep its location and capture time.
        </Label>
      </Button>}
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      {selection && <Action label={busy ? 'Uploading…' : USE_MOCKS ? 'Add demo video' : 'Upload video'}
        icon={ArrowUpFromLine} disabled={busy} onPress={submit} />}
    </View>}
    {USE_MOCKS && <Label style={ui.small}>Demo mode · Videos stay on this device until you reload or sign out.</Label>}
  </Screen>;
}
