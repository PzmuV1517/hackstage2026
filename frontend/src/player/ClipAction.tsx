import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Clapperboard, Play, RotateCcw } from 'lucide-react-native';
import { getClip, USE_MOCKS } from '../api';
import { Button, Label } from '../components/UI';
import { color, space, ui } from '../theme';
import { saveClip, startClip, useAccount } from './account';
import { ProfileForm } from './ProfileForm';
import { Action } from './Screen';

type Props = { songPlayId: string; onWatch: (url: string) => void };

export function ClipAction({ songPlayId, onWatch }: Props) {
  const account = useAccount();
  const [showProfile, setShowProfile] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const clip = account?.clips?.[songPlayId];

  useEffect(() => {
    if (typeof clip !== 'object' || clip.status !== 'rendering' || checkFailed) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const next = await getClip(clip.id);
        if (active) saveClip(songPlayId, next);
      } catch {
        if (active) setCheckFailed(true);
      }
    }, 3000);
    return () => { active = false; clearTimeout(timer); };
  }, [clip, songPlayId, checkFailed]);

  if (!account) return null;
  if (!account.user && showProfile) return <>
    <ProfileForm />
    <Button onPress={() => setShowProfile(false)}><Label>Cancel</Label></Button>
  </>;
  if (!clip) return <Action label="Create clip" icon={Clapperboard}
    onPress={() => account.user ? startClip(songPlayId) : setShowProfile(true)} />;

  if (checkFailed) return <>
    <Label accessibilityRole="alert">Couldn’t check your clip’s status.</Label>
    <Action label="Check again" icon={RotateCcw} onPress={() => setCheckFailed(false)} />
  </>;
  if (clip === 'submitting' || (clip !== 'error' && clip.status === 'rendering')) {
    return <View style={[ui.row, ui.center, { minHeight: 48, gap: space.sm }]}>
      <ActivityIndicator color={color.accent} />
      <Label accessibilityLiveRegion="polite">Creating clip…</Label>
    </View>;
  }
  if (clip !== 'error' && clip.status === 'ready' && clip.url) {
    const url = clip.url;
    return <Action label={USE_MOCKS ? 'Watch demo clip' : 'Watch clip'} icon={Play} onPress={() => onWatch(url)} />;
  }
  return <>
    <Label accessibilityRole="alert">Couldn’t create your clip.</Label>
    <Action label="Retry clip" icon={RotateCcw} onPress={() => startClip(songPlayId)} />
  </>;
}
