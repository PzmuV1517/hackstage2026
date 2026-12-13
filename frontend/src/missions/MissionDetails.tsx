import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { CalendarClock, Check, CheckCircle2, Copy, ExternalLink, Navigation, Send, Upload } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { DEMO_MODE } from '../api';
import { Press, spring, tick } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { Pill, Rise } from '../player/Media';
import { color, fonts, ui } from '../theme';
import { clock, date, zone } from '../utils/time';
import { Accept, Metadata, MissionCover } from './MissionCards';
import { useObjective, useObjectives } from './MissionProvider';
import { canSubmit, message, paramsFor, type Objective } from './model';
import { DemoNote, LinkRow, Missing, Notice, Page } from './Shared';
import { styles } from './styles';

export async function openPost(url: string) {
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener,noreferrer');
  else await Linking.openURL(url);
}

function Hashtags({ tags }: { tags: string[] }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const text = tags.join(' ');
  async function copy() {
    try {
      if (!await Clipboard.setStringAsync(text)) throw new Error();
      setCopied(true);
      setError(false);
      tick();
    } catch { setError(true); setCopied(false); }
  }
  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timeout);
  }, [copied]);
  if (!text) return null;
  return <View style={{ gap: 7 }}>
    <View style={[styles.surface, ui.row, { paddingLeft: 14, paddingRight: 7, minHeight: 55, borderRadius: 14 }]}>
      <Label selectable style={{ flex: 1, fontFamily: fonts.medium, fontSize: 14, color: color.vip }}>{text}</Label>
      <Press accessibilityLabel="Copy hashtags" onPress={copy} style={[ui.control, ui.row, { paddingHorizontal: 8, gap: 5 }]}>
        {copied ? <Check size={17} color={color.accent} /> : <Copy size={17} color={color.text} />}
        <Label accessibilityLiveRegion="polite" style={[styles.tag, copied && { color: color.accent }]}>{copied ? 'Copied' : 'Copy'}</Label>
      </Press>
    </View>
    {error && <Notice>Couldn’t copy. Select the hashtags and copy them manually.</Notice>}
  </View>;
}

export function Requirements({ item, short = false }: { item: Objective; short?: boolean }) {
  const site = item.kind === 'location' ? item.site : undefined;
  const tags = item.kind === 'tiktok' ? item.challenge.hashtags : [];
  const window = site?.mission;
  const qr = item.kind === 'tiktok' && item.challenge.kind === 'qr';
  const instructions = item.kind === 'preview' ? item.steps : qr ? [item.description, 'Tap “Scan QR code” and point your camera at the code.',
    'The mission completes the moment the code is recognised.'] :
    site ? [item.description, 'Use the original video with its recording time and location intact.'] :
    [item.description, short ? 'Choose the same video you posted on TikTok.' :
      'Post on TikTok from your linked account' + (tags.length ? ' with all the hashtags below.' : '.'),
    ...(short ? [] : ['Return here and submit the original video for verification.'])];
  return <View style={{ gap: 11 }}>
    <Label style={styles.section}>{short ? 'Mission requirements' : 'What to do'}</Label>
    {instructions.map((text, i) => <View key={i} style={[ui.row, { alignItems: 'flex-start', gap: 11 }]}>
      <View style={[ui.center, { width: 23, height: 23, borderRadius: 12, backgroundColor: '#cb7cff' }]}>
        <Label style={{ color: color.bg, fontFamily: fonts.heading, fontSize: 13 }}>{i + 1}</Label>
      </View>
      <Label style={[styles.body, { color: color.silver, flex: 1, paddingTop: 1 }]}>{text}</Label>
    </View>)}
    {window && <View style={[ui.row, { paddingTop: 7, gap: 12 }]}>
      <CalendarClock color={color.vip} size={22} />
      <View style={{ flex: 1, gap: 2 }}>
        <Label style={{ fontFamily: fonts.medium, fontSize: 13 }}>{DEMO_MODE ? 'Demo recording window' : 'Recording window'}</Label>
        <Label style={styles.small}>{date(window.startsAt)} {window.startsAt.slice(0, 4)} · {clock(window.startsAt)} – {window.startsAt.slice(0, 10) !== window.endsAt.slice(0, 10) && date(window.endsAt) + ' '}{clock(window.endsAt)} · {zone(window.startsAt)}</Label>
      </View>
    </View>}
    {short ? !!tags.length && <Label selectable style={[styles.body, { color: color.vip }]}>{tags.join(' ')}</Label> :
      !!tags.length && <Hashtags tags={tags} />}
  </View>;
}

function Actions({ item }: { item: Objective }) {
  const { list } = useObjectives();
  const [error, setError] = useState('');
  const params = paramsFor(item);
  const submit = () => router.push({ pathname: '/missions/submit', params });
  if (item.kind === 'preview') return <DemoNote>Coming soon. This mission completes automatically once it launches.</DemoNote>;
  if (item.kind === 'location') {
    const { status, estimate, mission } = item.site;
    if (mission.completed) return <View style={ui.row}><CheckCircle2 size={20} color={color.accent} />
      <Label style={{ color: color.accent }}>Mission completed</Label></View>;
    if (mission.review === 'pending') return <Label style={styles.body}>Submitted for organizer review.</Label>;
    if (status !== 'Available') return <Label style={styles.body}>
      {status === 'Ended' ? 'This recording window has ended.' : 'The recording window hasn’t opened yet.'}
    </Label>;
    return <View style={{ gap: 11 }}>
      {estimate && <Pill label="Get directions" icon={Navigation} onPress={() => {
        tick();
        router.navigate({ pathname: '/map', params: { missionId: mission.id, demoLocation: '1' } });
      }} />}
      <Pill secondary={!!estimate} label="Submit video" icon={Upload} onPress={submit} />
      {estimate && <Label style={[styles.small, { textAlign: 'center' }]}>Demo Location uses simulated GPS and estimated distances.</Label>}
      <DemoNote>Uploads stay on this device and don’t change your progress.</DemoNote>
    </View>;
  }
  const { claim, id } = item.challenge;
  if (item.challenge.kind === 'qr') return claim?.status === 'passed' ?
    <View style={ui.row}><CheckCircle2 size={20} color={color.accent} />
      <Label style={{ color: color.accent }}>QR scanned · +{claim.points} credits</Label></View> :
    <Pill label="Scan QR code" onPress={() => router.push({ pathname: '/missions/scan', params })} />;
  const verify = () => router.push({ pathname: '/missions/verification', params });
  const connect = () => router.push({ pathname: '/missions/tiktok', params: { challengeId: id } });
  if (!claim) return <>
    <Accept item={item} />
    <DemoNote>Accepting previews the flow. No real rewards are issued.</DemoNote>
  </>;
  if (!canSubmit(claim)) return <Pill label={item.action} onPress={verify} />;
  return <View style={{ gap: 11 }}>
    {claim.status !== 'accepted' && <Notice>{claim.reason || item.status}</Notice>}
    {!!error && <Notice>{error}</Notice>}
    {!list?.tiktok.connected ? <Pill label="Connect TikTok" onPress={connect} /> : <>
      <Pill label="Open TikTok" secondary icon={ExternalLink} onPress={() =>
        openPost('https://www.tiktok.com/upload').catch(e => setError(message(e)))} />
      <Pill icon={Send} label={claim.status === 'accepted' ? 'I posted it' : 'Retry verification'} onPress={submit} />
      <DemoNote>TikTok opens separately. No post is needed to preview submission.</DemoNote>
    </>}
    {claim.status !== 'accepted' && <LinkRow label="View verification" onPress={verify} />}
  </View>;
}

function Expanded({ item }: { item: Objective }) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(reduced ? 1 : 0.9);
  useEffect(() => { scale.value = withSpring(1, spring); }, []);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <>
    <Animated.View style={[{ marginHorizontal: -17 }, motion]}><MissionCover item={item} expanded /></Animated.View>
    <Rise>
      <View style={{ gap: 10 }}>
        <Label style={styles.title} accessibilityRole="header">{item.title.replaceAll('-', '‑')}</Label>
        <Metadata item={item} />
      </View>
      <View style={[ui.line, { paddingTop: 15 }]}><Requirements item={item} /></View>
      <Actions item={item} />
    </Rise>
  </>;
}

export default function MissionDetails() {
  const { item, missing, fromMap, error, refresh } = useObjective();
  return <Page title="Mission details" fromMap={fromMap}>
    {!item ? <Missing error={missing} accountRequired /> : <>
      {item.kind === 'tiktok' && !!error && <Notice retry={refresh}>{error}</Notice>}
      <Expanded key={item.key} item={item} />
    </>}
  </Page>;
}
