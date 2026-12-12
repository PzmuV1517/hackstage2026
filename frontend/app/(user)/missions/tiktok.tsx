import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { BadgeCheck, Check, Music2, ShieldCheck, Trophy, Unlink, Zap } from 'lucide-react-native';
import { connectTikTok, disconnectTikTok, USE_MOCKS } from '../../../src/api';
import { tick } from '../../../src/components/AnimatedTabs';
import { Label, Wordmark } from '../../../src/components/UI';
import { useObjectives } from '../../../src/missions/MissionProvider';
import { DemoNote, LinkRow, Missing, Notice, Page, TikTokMark } from '../../../src/missions/Shared';
import { message } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { Pill, Rise } from '../../../src/player/Media';
import { color, fonts, ui } from '../../../src/theme';

const benefits = [
  { icon: Zap, title: 'Post on TikTok', body: 'Use the mission hashtags in your caption.' },
  { icon: ShieldCheck, title: 'Verify your post', body: 'Return here and submit your original video.' },
  { icon: Trophy, title: 'Earn credits', body: 'Get rewarded when your submission passes.' },
];

export default function TikTokAccount() {
  const { challengeId, tiktok } = useLocalSearchParams<{ challengeId?: string; tiktok?: string }>();
  const { account, list, refresh, previewLink, error } = useObjectives();
  const [resume, setResume] = useState(challengeId);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [changed, setChanged] = useState(false);
  const key = account?.user && 'crowdly.tiktok.return.' + account.user.id;
  const connected = list?.tiktok.connected;
  const username = list?.tiktok.username;
  const mission = list?.items.find(c => c.id === resume && c.claim);

  useEffect(() => {
    if (!tiktok) return;
    void refresh();
    if (!key || challengeId) return;
    let active = true;
    AsyncStorage.getItem(key).then(id => {
      if (!active || !id) return;
      setResume(id);
      return AsyncStorage.removeItem(key);
    }).catch(() => {});
    return () => { active = false; };
  }, [key, challengeId, tiktok, refresh]);

  async function toggle() {
    if (busy) return;
    setIssue('');
    setBusy(true);
    try {
      if (USE_MOCKS) previewLink(!connected);
      else if (connected) {
        await disconnectTikTok();
        await refresh();
      } else {
        const { url } = await connectTikTok();
        if (key) {
          if (mission) await AsyncStorage.setItem(key, mission.id);
          else await AsyncStorage.removeItem(key);
        }
        if (Platform.OS === 'web') window.location.assign(url);
        else await Linking.openURL(url);
      }
      setChanged(true);
      tick();
    } catch (e) { setIssue(message(e)); }
    finally { setBusy(false); }
  }

  return <Page title="TikTok account">
    {!changed && tiktok === 'error' && <Notice>TikTok connection failed. Check your permissions and try again.</Notice>}
    {!list ? <Missing error={error} accountRequired /> : <>
      {!!error && <Notice retry={refresh}>{error}</Notice>}
      <View style={[ui.center, { marginTop: 16, marginBottom: 8, gap: 25 }]}>
        <View style={[styles.surface, ui.center, { width: 96, height: 96, backgroundColor: '#0e0912', borderRadius: 25,
          borderColor: '#dd86ff', boxShadow: '0px 0px 49px #ad28df94' }]}>
          <TikTokMark size={57} />
        </View>
        <Wordmark textOnly compact />
      </View>
      <Rise key={String(connected)}>
        <Label style={[ui.title, { textAlign: 'center', lineHeight: 34 }]}>
          {connected ? USE_MOCKS ? 'TikTok demo linked' : 'TikTok connected' : 'Connect your TikTok account'}
        </Label>
        {connected ? <View style={[styles.panel, ui.row]}>
          <View style={[styles.circle, { backgroundColor: '#2b3514', height: 46, width: 46, borderRadius: 23 }]}>
            <Label style={{ color: color.accent, fontFamily: fonts.heading, fontSize: 21 }}>{username?.[0]?.toUpperCase() ?? 'T'}</Label>
          </View>
          <View style={{ flex: 1, gap: 3 }}>
            <Label style={{ fontFamily: fonts.medium }}>{username ? '@' + username : USE_MOCKS ? 'Demo account' : 'TikTok account'}</Label>
            <Label style={[styles.small, { color: color.accent }]}>{USE_MOCKS ? 'Example connection' : 'Connected'}</Label>
          </View>
          <BadgeCheck color={color.accent} size={24} />
        </View> : <Label style={[styles.body, { textAlign: 'center' }]}>
          Link TikTok so Crowdly can find your posts. Your Crowdly sign-in stays the same.
        </Label>}
        {!changed && tiktok === 'connected' && !connected && <Notice retry={refresh}>
          The link hasn’t been confirmed by Crowdly. Check again.
        </Notice>}
        {benefits.map(({ icon: Icon, title, body }) => <View style={[ui.row, { gap: 13 }]} key={title}>
          <View style={[styles.circle, { backgroundColor: '#252a12', borderRadius: 12 }]}><Icon size={20} color={color.accent} /></View>
          <View style={{ gap: 2, flex: 1 }}><Label style={{ fontFamily: fonts.medium }}>{title}</Label><Label style={styles.small}>{body}</Label></View>
        </View>)}
        <DemoNote>Only the example connection changes. No real account is linked or disconnected.</DemoNote>
        {!!issue && <Notice>{issue}</Notice>}
        {connected && <Pill icon={Check} label={mission ? 'Continue mission' : 'Back to Missions'} onPress={() => {
          if (mission) router.dismissTo({ pathname: '/missions/detail', params: { challengeId: mission.id } });
          else router.dismissTo('/missions');
        }} />}
        <Pill icon={connected ? Unlink : Music2} label={busy ? 'Please wait…' : connected ? 'Disconnect TikTok' : 'Connect TikTok'}
          secondary={connected} disabled={busy} onPress={toggle} />
        {!connected && mission && <LinkRow label="Return to mission" onPress={() =>
          router.dismissTo({ pathname: '/missions/detail', params: { challengeId: mission.id } })} />}
      </Rise>
    </>}
  </Page>;
}
