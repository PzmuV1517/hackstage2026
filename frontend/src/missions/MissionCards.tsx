import { useState } from 'react';
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowRight, Check, ChevronRight, Coins, MapPin, PersonWalking } from 'lucide-react-native';
import { acceptChallenge } from '../api';
import { Press, tick } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { useObjectives } from './MissionProvider';
import { message, paramsFor, type Objective } from './model';
import { Notice, number, TikTokMark } from './Shared';
import { styles } from './styles';

type Props = { item: Objective };

export function MissionCover({ item, expanded, featured }: Props & { expanded?: boolean; featured?: boolean }) {
  const challenge = item.kind === 'tiktok' ? item.challenge : undefined;
  const reward = item.kind === 'preview' ? item.reward : challenge?.claim?.status === 'passed' ? challenge.claim.points : item.kind === 'location' ? item.site.mission.points : challenge?.points;
  const badge = featured ? 'FEATURED' : item.kind === 'preview' ? item.badge : challenge?.kind === 'qr' ? 'QR' :
    challenge?.brand ? 'SPONSORED' : challenge ? 'TIKTOK' : 'ON SITE';
  return <View style={{ width: '100%', aspectRatio: expanded ? 1.86 : featured ? 2.4 : 2.9, backgroundColor: '#17101e' }}>
    <Image source={item.image} style={styles.image} />
    <View style={[ui.between, { padding: 13 }]}>
      <View style={[styles.badge, { backgroundColor: '#d487ff' }]}>
        <Label style={[styles.tag, { color: '#180723', fontSize: 10 }]}>{badge}</Label>
      </View>
      {!!reward && <View style={[styles.badge, ui.row, { backgroundColor: '#090906ed', gap: 5, borderColor: color.accent, borderWidth: 1 }]}>
        <Coins size={14} color={color.accent} />
        <Label style={[styles.tag, { fontSize: 12, color: color.accent }]}>+{number(reward)} credits</Label>
      </View>}
    </View>
  </View>;
}

export function Metadata({ item }: Props) {
  const site = item.kind === 'location' ? item.site : undefined;
  const estimate = site?.estimate;
  const brand = item.kind === 'tiktok' ? item.challenge.brand : null;
  const qr = item.kind === 'tiktok' && item.challenge.kind === 'qr';
  const failed = item.kind === 'tiktok' && ['failed', 'not_found'].includes(item.challenge.claim?.status ?? '');
  const tint = failed ? color.sponsor : item.group === 'In Review' ? '#d394ff' :
    (item.status === 'Ended' || item.status === 'Upcoming') ? color.secondary : color.accent;
  return <View style={[ui.row, { flexWrap: 'wrap', columnGap: 12, rowGap: 6 }]}>
    <View style={[ui.row, { gap: 5 }]}>
      {item.group === 'Completed' ? <Check size={15} color={tint} /> :
        <View style={{ width: 6, height: 6, backgroundColor: tint, borderRadius: 4 }} />}
      <Label style={[styles.tag, { fontSize: 12, color: tint }]}>{item.status}</Label>
    </View>
    <View style={[ui.row, { gap: 5, maxWidth: '100%' }]}>
      {site || qr || item.kind === 'preview' ? <MapPin size={14} color={color.silver} /> : <TikTokMark size={14} />}
      <Label style={[styles.small, { flexShrink: 1, color: color.silver }]}>{site ? site.location : qr ? 'Scan a QR code' :
        item.kind === 'preview' ? item.where :
        brand ? 'TikTok · ' + brand : 'TikTok'}</Label>
    </View>
    {estimate && <View style={[ui.row, { gap: 4 }]}>
      <PersonWalking size={15} color={color.silver} />
      <Label style={[styles.small, { color: color.silver }]}>{estimate.minutes} min · {estimate.metres} m</Label>
    </View>}
  </View>;
}

export function Accept({ item, inCard = false }: Props & { inCard?: boolean }) {
  const { update, signedOut } = useObjectives();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function accept() {
    if (signedOut) return router.navigate('/profile');
    if (busy || item.kind !== 'tiktok' || item.challenge.claim) return;
    setBusy(true);
    setError('');
    try {
      const result = await acceptChallenge(item.challenge.id);
      update(result);
      tick();
      if (inCard) router.push({ pathname: '/missions/detail', params: paramsFor(item) });
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <View style={{ gap: 8 }}>
    {!!error && <Notice>{error}</Notice>}
    <Press accessibilityLabel="Accept mission" disabled={busy} onPress={accept}
      style={[ui.control, ui.row, { backgroundColor: color.accent, minHeight: inCard ? 43 : 52, opacity: busy ? 0.6 : 1 }]}>
      <Check color={color.bg} size={19} strokeWidth={2.5} />
      <Label style={{ color: color.bg, fontFamily: fonts.medium }}>{busy ? 'Accepting…' : 'Accept mission'}</Label>
    </Press>
  </View>;
}

export function MissionCard({ item, featured }: Props & { featured: boolean }) {
  const params = paramsFor(item);
  const detail = () => router.push({ pathname: '/missions/detail', params });
  const challenge = item.kind === 'tiktok' ? item.challenge : undefined;
  const verification = challenge?.claim && challenge.claim.status !== 'accepted';
  const next = () => {
    if (challenge?.kind === 'qr') router.push({ pathname: challenge.claim ? '/missions/detail' : '/missions/scan', params });
    else if (verification && item.group === 'In Progress') router.push({ pathname: '/missions/submit', params });
    else if (verification) router.push({ pathname: '/missions/verification', params });
    else detail();
  };
  return <View style={[styles.surface, featured && { borderColor: '#793d91', backgroundColor: '#19131e',
    boxShadow: 'inset 0px -14px 36px #710b891c' }]}>
    <Press accessibilityLabel={item.title} accessibilityHint="Open mission details" style={{ alignItems: 'stretch' }}
      pressedScale={0.98} onPress={detail}>
      <MissionCover item={item} featured={featured} />
      <View style={{ padding: 15, paddingBottom: 10, gap: 8 }}>
        <View style={ui.between}>
          <Label style={[styles.section, { flex: 1, fontSize: featured ? 22 : 20 }]}>{item.title.replaceAll('-', '‑')}</Label>
          <ChevronRight color={color.text} size={21} />
        </View>
        <Metadata item={item} />
        <Label style={[styles.body, { fontSize: 13, lineHeight: 18 }]}>{item.description}</Label>
      </View>
    </Press>
    <View style={{ paddingHorizontal: 13, paddingBottom: 13, paddingTop: 3 }}>
      {challenge && !challenge.claim && challenge.kind !== 'qr' ? <Accept item={item} inCard /> :
        <Press accessibilityLabel={item.action} onPress={next} style={[ui.control, ui.row,
          { borderWidth: 1, borderColor: featured ? '#9155ac' : '#413e46', backgroundColor: featured ? '#35203f' : '#242327' }]}>
          <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>{item.action}</Label>
          <ArrowRight size={17} color={color.text} />
        </Press>}
    </View>
  </View>;
}
