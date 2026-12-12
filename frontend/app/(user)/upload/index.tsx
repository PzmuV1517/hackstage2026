import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import * as Linking from 'expo-linking';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Check, CircleAlert, Copy, ExternalLink, Music2, Send, Trophy, Unlink } from 'lucide-react-native';
import type { Challenge, ChallengeList } from '../../../../contract/types';
import { acceptChallenge, claimChallenge, connectTikTok, disconnectTikTok, getChallenges, USE_MOCKS } from '../../../src/api';
import { Button, Label } from '../../../src/components/UI';
import { useAccount } from '../../../src/player/account';
import { media, Pill, Progress, Rise } from '../../../src/player/Media';
import { ProfileForm } from '../../../src/player/ProfileForm';
import { pickVideo } from '../../../src/player/pickVideo';
import { Screen } from '../../../src/player/Screen';
import { color, fonts, radius, space, ui } from '../../../src/theme';

// Demo rig: challenges whose clip is preloaded on the server (backend/data/demo), so "I posted it" skips the picker.
const demoClip = (process.env.EXPO_PUBLIC_DEMO_CLIP_CHALLENGES ?? '').split(',').filter(Boolean);
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.';

function open(url: string) {
  if (Platform.OS === 'web') window.location.assign(url);
  else Linking.openURL(url);
}

function Hashtags({ tags }: { tags: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = tags.join(' ');
  async function copy() {
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return <View style={[ui.row, { backgroundColor: color.raised, borderRadius: radius.md, padding: space.md }]}>
    <Label selectable style={{ flex: 1, fontFamily: fonts.medium, color: color.accent }}>{text}</Label>
    {Platform.OS === 'web' && <Button onPress={copy} accessibilityLabel="Copy hashtags" style={ui.control}>
      {copied ? <Check size={18} color={color.accent} /> : <Copy size={18} color={color.text} />}
    </Button>}
  </View>;
}

function Card({ item, tiktok, update }: { item: Challenge; tiktok: boolean; update: (c: Challenge) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const claim = item.claim;
  async function run(action: () => Promise<Challenge>) {
    setBusy(true);
    setError('');
    try { update(await action()); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <Rise><View style={media.dark}>
    <View style={ui.between}>
      <View style={{ flex: 1, gap: space.xs }}>
        {item.brand && <Label style={media.eyebrow}>{item.brand.toUpperCase()}</Label>}
        <Label style={ui.heading}>{item.title}</Label>
      </View>
      <View style={[media.badge, ui.row, { gap: space.xs }]}>
        <Trophy size={14} color={color.accent} />
        <Label style={[ui.number, { fontFamily: fonts.medium }]}>{item.points}</Label>
      </View>
    </View>
    <Label style={media.sub}>{item.description}</Label>

    {!claim ? <Pill label="Accept challenge" icon={Check} disabled={busy} onPress={() => run(() => acceptChallenge(item.id))} /> :
      claim.status === 'checking' ? <Progress label="Checking your TikTok…" /> :
      claim.status === 'passed' ? <View style={{ gap: space.sm }}>
        <View style={ui.row}><Check size={18} color={color.accent} />
          <Label style={{ color: color.accent, fontFamily: fonts.medium }}>Done · +{claim.points + claim.viewPoints} points</Label></View>
        <Label style={ui.small}>{claim.views.toLocaleString()} views on TikTok · +{claim.viewPoints} points from views</Label>
        {claim.postUrl && <Pill secondary label="View on TikTok" icon={ExternalLink} onPress={() => open(claim.postUrl!)} />}
      </View> : <View style={{ gap: space.md }}>
        <Label style={ui.small}>1. Post it on TikTok with all of these hashtags in the caption:</Label>
        <Hashtags tags={item.hashtags} />
        <Label style={ui.small}>2. Come back, tap “I posted it” and pick the same video. We find your post and check the clip.</Label>
        {(claim.status === 'not_found' || claim.status === 'failed') && claim.reason &&
          <View style={ui.row}><CircleAlert size={16} color={color.food} />
            <Label style={[ui.small, { flex: 1, color: color.food }]}>{claim.status === 'failed' ? 'Not accepted: ' : ''}{claim.reason}</Label></View>}
        <View style={[ui.row, { flexWrap: 'wrap' }]}>
          <Pill secondary label="Open TikTok" icon={Music2} onPress={() => open('https://www.tiktok.com/upload')} />
          <Pill label="I posted it" icon={Send} disabled={busy || !tiktok} onPress={async () => {
            if (demoClip.includes(item.id)) return run(() => claimChallenge(item.id)); // demo rig: the server has the clip
            const clip = await pickVideo().catch(() => null);
            if (clip) run(() => claimChallenge(item.id, clip.file));
          }} />
        </View>
        {!tiktok && <Label style={ui.small}>Connect your TikTok above first.</Label>}
      </View>}
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
  </View></Rise>;
}

export default function Challenges() {
  const account = useAccount();
  const user = account?.user;
  const { tiktok: linked } = useLocalSearchParams<{ tiktok?: string }>();
  const [data, setData] = useState<ChallengeList>();
  const [error, setError] = useState('');
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    try { setData(await getChallenges()); setError(''); } catch (e) { setError(message(e)); }
  }, [user]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const checking = data?.items.some(c => c.claim?.status === 'checking');
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [checking, load]);

  function update(c: Challenge) {
    setData(d => d && { ...d, items: d.items.map(x => x.id === c.id ? c : x) });
  }
  async function connect() {
    setConnecting(true);
    try { open((await connectTikTok()).url); } catch (e) { setError(message(e)); setConnecting(false); }
  }
  async function disconnect() {
    try { await disconnectTikTok(); await load(); } catch (e) { setError(message(e)); }
  }

  if (!account) return <Screen title="Challenges"><ActivityIndicator color={color.accent} /></Screen>;
  return <Screen title="Challenges" action={<Button onPress={() => router.navigate('/profile')}>
    <Label numberOfLines={1} style={{ maxWidth: 160, color: color.accent }}>{user ? '@' + user.username : 'Sign in'}</Label>
  </Button>}>
    {!user ? <><Label style={media.sub}>Sign in to take on challenges and earn points.</Label><ProfileForm /></> : !data ?
      (error ? <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label> : <ActivityIndicator color={color.accent} />) : <>
      <View style={[ui.panel, { gap: space.md }]}>
        <View style={ui.between}>
          <View><Label style={media.eyebrow}>YOUR POINTS</Label><Label style={[ui.title, ui.number]}>{data.points}</Label></View>
          <Trophy size={34} color={color.accent} />
        </View>
        {linked === 'connected' && <Label style={{ color: color.accent }}>TikTok connected.</Label>}
        {linked === 'error' && <Label style={{ color: color.food }}>TikTok wasn’t connected. Please try again and allow every permission.</Label>}
        {data.tiktok.connected ? <View style={ui.between}>
          <View style={ui.row}><Music2 size={18} color={color.text} /><Label>TikTok · @{data.tiktok.username}</Label></View>
          <Button onPress={disconnect} accessibilityLabel="Disconnect TikTok" style={ui.control}><Unlink size={18} color={color.secondary} /></Button>
        </View> : <>
          <Label style={media.sub}>Post your videos on TikTok. Connect it once so we can find your posts and pay your points.</Label>
          <Pill label={connecting ? 'Opening TikTok…' : 'Connect TikTok'} icon={Music2} disabled={connecting} onPress={connect} />
        </>}
      </View>
      {data.items.map(item => <Card key={item.id} item={item} tiktok={data.tiktok.connected} update={update} />)}
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      {USE_MOCKS && <Label style={[ui.small, { textAlign: 'center' }]}>Demo mode · challenge results are examples.</Label>}
    </>}
  </Screen>;
}
