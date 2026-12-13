import { useRef, useState } from 'react';
import { Modal, Platform, ScrollView, View } from 'react-native';
import { uuid } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { CalendarDays, Check, Gift, MapPin, Sparkle, Ticket, Zap } from 'lucide-react-native';
import type { Redemption, Reward, RewardStore } from '../../../../../contract/types';
import { ApiError, redeemReward, USE_MOCKS } from '../../../../src/api';
import { Press, tick } from '../../../../src/components/AnimatedTabs';
import { Label } from '../../../../src/components/UI';
import { Notice } from '../../../../src/missions/Shared';
import { message } from '../../../../src/missions/model';
import { previewRedemption } from '../../../../src/missions/store/demo';
import { blocked, period, points } from '../../../../src/missions/store/model';
import { Category, Cover, Empty, Line, StoreAction, StorePage, s } from '../../../../src/missions/store/StoreUI';
import { useStore } from '../../../../src/missions/store/useStore';

// Browsers only offer crypto.randomUUID (which expo's uuid.v4 uses on web) on HTTPS or localhost;
// getRandomValues also works on a plain-HTTP demo address.
function requestId() {
  if (Platform.OS !== 'web') return uuid.v4();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
import { styles } from '../../../../src/missions/styles';
import { color, fonts, ui } from '../../../../src/theme';

function Detail({ item, data, owner, refresh }: {
  item: Reward; data: RewardStore; owner: string; refresh: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const request = useRef<Redemption | null>(null);
  const reason = blocked(item, data);
  const remaining = data.available - item.points;

  async function submit() {
    if (pending.current || reason) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      request.current ??= { requestId: requestId(), revision: item.revision, previousCount: item.claimed };
      const result = await (USE_MOCKS ? previewRedemption(owner, item.id, request.current) :
        redeemReward(item.id, request.current));
      tick();
      setConfirm(false);
      router.replace({ pathname: '/missions/store/redeemed', params: { id: result.voucherId } });
    } catch (e) {
      setError(message(e));
      if (e instanceof ApiError && e.status && e.status < 500) {
        setConfirm(false);
        request.current = null;
        refresh();
      }
    } finally { pending.current = false; setBusy(false); }
  }

  return <>
    <View style={{ marginHorizontal: -3 }}>
      <View style={{ borderRadius: 22, overflow: 'hidden', width: '100%', aspectRatio: 1.94 }}>
        <Cover image={item.image} />
      </View>
      <View style={[s.panel, { marginTop: -15, gap: 12, paddingTop: 10, paddingHorizontal: 16, backgroundColor: '#15151a' }]}>
        <Category category={item.category} />
        <View style={{ gap: 6 }}>
          <Label accessibilityRole="header" style={styles.title}>{item.title}</Label>
          <Label style={[styles.body, { fontSize: 15 }]}>{item.description}</Label>
        </View>
        {item.benefits.map((benefit, i) => <Line key={i} icon={i ? Check : Zap}>{benefit}</Line>)}
        <Line icon={Ticket}>{item.conditions}</Line>
        <Line icon={CalendarDays}>{period(item)} · {item.perUser === 1 ? 'One per person' : item.perUser + ' per person'}</Line>
        <Line icon={MapPin}>{item.location}</Line>
        {item.minClaims > 0 && <Line icon={Check}>{item.minClaims} verified {item.minClaims === 1 ? 'mission' : 'missions'} required</Line>}
        <View style={[s.panel, { padding: 13, borderRadius: 17, backgroundColor: '#202026', gap: 10 }]}>
          <View style={ui.between}>
            <View style={ui.row}><Sparkle color={color.accent} size={22} />
              <Label style={s.amount}>{points(item.points)}</Label></View>
            <View style={{ alignItems: 'flex-end' }}>
              <Label style={s.small}>Availability</Label>
              <Label style={s.link}>{item.remaining.toLocaleString('en-US')} left</Label>
            </View>
          </View>
          {owner !== 'guest' && <View style={[ui.between, ui.line, { paddingTop: 8, flexWrap: 'wrap' }]}>
            <Label style={s.small}>Balance · {points(data.available)}</Label>
            <Label style={s.small}>{remaining < 0 ? points(-remaining) + ' short' : 'After · ' + points(remaining)}</Label>
          </View>}
        </View>
        {!!error && !confirm && <Notice>{error}</Notice>}
        {owner === 'guest' && !USE_MOCKS ? <StoreAction label="Sign in to redeem" onPress={() => router.navigate('/profile')} /> :
        <StoreAction disabled={!!reason || busy} label={reason || (USE_MOCKS ? 'Preview for ' : 'Redeem for ') + points(item.points)}
          onPress={() => { setError(''); setConfirm(true); }} />}
        {item.claimed > 0 && <StoreAction secondary icon={Gift} label="View in My Rewards" onPress={() => router.push('/missions/store/mine')} />}
        {owner !== 'guest' && remaining < 0 && <Press style={ui.control} onPress={() => router.dismissTo('/missions')}><Label style={s.link}>Earn points in Missions</Label></Press>}
      </View>
    </View>
    <Modal visible={confirm} transparent animationType="fade" onRequestClose={() => { if (!busy) setConfirm(false); }}>
      <View style={{ flex: 1, backgroundColor: '#000b', justifyContent: 'flex-end', alignItems: 'center' }}>
        <View style={[s.panel, { maxHeight: '90%', width: '100%', maxWidth: 550, padding: 21, paddingBottom: 34 }]}>
          <ScrollView contentContainerStyle={{ gap: 15 }}>
            <Label accessibilityRole="header" style={styles.title}>{USE_MOCKS ? 'Preview redemption?' : 'Confirm redemption'}</Label>
            <Label style={[styles.section, { color: color.accent }]}>{item.title}</Label>
            <Label style={styles.body}>{item.conditions} {item.location} · {period(item)}.</Label>
            <Label style={{ fontFamily: fonts.medium }}>Spend {points(item.points)} · {points(remaining)} remaining</Label>
            {data.demo && <Label style={styles.small}>{USE_MOCKS ? 'Local preview only. No entry code will be issued.' :
              'Test voucher only. Not valid at the festival.'}</Label>}
            {!!error && <Notice>{error}</Notice>}
            <StoreAction disabled={busy || !!reason} label={busy ? 'Processing…' : USE_MOCKS ? 'Confirm preview' : 'Confirm and redeem'} onPress={submit} />
            <Press accessibilityLabel="Cancel" style={ui.control} disabled={busy} onPress={() => setConfirm(false)}>
              <Label style={styles.body}>Cancel</Label>
            </Press>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

export default function RewardDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useStore({ watch: true });
  const item = state.data?.items.find(i => i.id === id);
  return <StorePage title="Store" state={state} back={() => router.dismissTo('/missions/store')}>
    {state.data && (item ? <Detail key={[state.owner, item.id, item.revision].join(':')} data={state.data} item={item} owner={state.owner} refresh={state.refresh} /> :
      <Empty text="This offer is no longer available." />)}
  </StorePage>;
}
