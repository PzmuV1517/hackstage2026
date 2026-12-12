import { useEffect, useState } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import { Clapperboard, Download, Play, RotateCcw, Share2 } from 'lucide-react-native';
import type { ClipEdit } from '../../../contract/types';
import { getClip, USE_MOCKS } from '../api';
import { Button, Label } from '../components/UI';
import { color, space, ui } from '../theme';
import { hasAgreement, saveClip, startClip, useAccount } from './account';
import { AgreementPrompt } from './Agreement';
import { ProfileForm } from './ProfileForm';
import { Pill, Progress } from './Media';

export function Delivery({ url }: { url: string }) {
  const [message, set] = useState('');
  async function send(download: boolean) {
    set('');
    try {
      if (Platform.OS !== 'web') {
        if (download) await Linking.openURL(url);
        else await Share.share({ message: 'My Crowdly clip ' + url, url });
      } else if (download) {
        const response = await fetch(url);
        if (!response.ok) throw Error();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(await response.blob());
        link.download = 'crowdly.mp4';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      } else if (navigator.share) await navigator.share({ title: 'My Crowdly clip', url });
      else { await navigator.clipboard.writeText(url); set('Clip link copied.'); }
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      set('Couldn’t complete that action. Open the MP4 to save or share it.');
    }
  }
  return <>
    <View style={[ui.row, ui.center, { gap: space.xl }]}>
      <Button style={ui.row} onPress={() => send(true)}><Download size={18} color={color.accent} /><Label>{Platform.OS === 'web' ? 'Download MP4' : 'Open MP4'}</Label></Button>
      <Button style={ui.row} onPress={() => send(false)}><Share2 size={18} color={color.accent} /><Label>Share</Label></Button>
    </View>
    {!!message && <Button onPress={() => Linking.openURL(url)}><Label style={ui.small}>{message}</Label></Button>}
  </>;
}

type Props = { songPlayId: string; onWatch: (url: string) => void; edit?: ClipEdit; label?: string };

export function ClipAction({ songPlayId, onWatch, edit, label }: Props) {
  const account = useAccount();
  const [showProfile, setShowProfile] = useState(false);
  const [review, setReview] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const key = edit ? songPlayId + JSON.stringify(edit) : songPlayId;
  const clip = account?.clips?.[key];

  useEffect(() => {
    if (typeof clip !== 'object' || clip.status !== 'rendering' || checkFailed) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const next = await getClip(clip.id);
        if (active) saveClip(key, next);
      } catch {
        if (active) setCheckFailed(true);
      }
    }, 3000);
    return () => { active = false; clearTimeout(timer); };
  }, [clip, key, checkFailed]);

  if (!account) return null;
  if (edit && (USE_MOCKS || !edit.shots.length)) return <>
    <Pill label={label!} icon={Clapperboard} disabled onPress={() => {}} />
    <Label style={ui.small}>{USE_MOCKS ? 'Preview only in demo mode. Custom MP4 rendering needs the live API.' : 'Add a recording to create your clip.'}</Label>
  </>;
  if (!account.user && showProfile) return <>
    <ProfileForm />
    <Button onPress={() => setShowProfile(false)}><Label>Cancel</Label></Button>
  </>;
  function start() {
    if (!USE_MOCKS && account?.user && !hasAgreement(account.user)) setReview(true);
    else if (account?.user) void startClip(songPlayId, key, edit);
    else setShowProfile(true);
  }
  if (review && account.user && !hasAgreement(account.user)) return <AgreementPrompt close={() => setReview(false)} />;
  if (!clip) return <Pill label={label ?? (USE_MOCKS ? 'View sample clip' : 'Create clip')} secondary={!edit} icon={Clapperboard} onPress={start} />;
  if (checkFailed) return <>
    <Label accessibilityRole="alert">Couldn’t check your clip’s status.</Label>
    <Pill label="Check again" icon={RotateCcw} onPress={() => setCheckFailed(false)} />
  </>;
  if (clip === 'submitting' || (clip !== 'error' && clip.status === 'rendering')) {
    return <Progress label={USE_MOCKS ? 'Loading sample…' : 'Rendering MP4…'} />;
  }
  if (clip !== 'error' && clip.status === 'ready' && clip.url) {
    const url = clip.url;
    return <>
      <Pill label={USE_MOCKS ? 'Watch demo clip' : 'Watch clip'} icon={Play} onPress={() => onWatch(url)} />
      {!USE_MOCKS && <Delivery url={url} />}
    </>;
  }
  return <>
    <Label accessibilityRole="alert">Couldn’t create your clip. Check the recording ranges and try again.</Label>
    <Pill label="Retry clip" icon={RotateCcw} onPress={start} />
  </>;
}
