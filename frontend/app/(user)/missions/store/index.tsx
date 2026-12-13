import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { CalendarDays, Check, ChevronDown, Gift, MapPin, ShoppingBag, Sparkle, Triangle } from 'lucide-react-native';
import type { Reward, RewardStore } from '../../../../../contract/types';
import { AnimatedTabs, Press } from '../../../../src/components/AnimatedTabs';
import { Label, Wordmark } from '../../../../src/components/UI';
import { Rise } from '../../../../src/player/Media';
import { color, fonts, ui } from '../../../../src/theme';
import { styles } from '../../../../src/missions/styles';
import { Category, Cover, Empty, StorePage, s } from '../../../../src/missions/store/StoreUI';
import { blocked, period, points } from '../../../../src/missions/store/model';
import { useAccount } from '../../../../src/player/account';
import { useStore } from '../../../../src/missions/store/useStore';

const tabs = [{ label: 'All' }, { label: 'Gifts' }, { label: 'Upgrades' }, { label: 'Discounts' }];
const types = [null, 'freebie', 'perk', 'discount'];

function StoreHeader({ data }: { data: RewardStore }) {
  const [open, toggle] = useState(false);
  const small = useWindowDimensions().width < 380;
  const guest = !useAccount()?.user;
  const active = data.vouchers.filter(item => item.status === 'active').length;
  return <>
    <View style={[ui.between, { gap: small ? 5 : 11 }]}>
      <Press accessibilityLabel="Back to Missions" onPress={() => router.dismissTo('/missions')} style={ui.control}>
        <Wordmark textOnly compact />
      </Press>
      <Press accessibilityLabel="Choose festival" accessibilityState={{ expanded: open }}
        onPress={() => toggle(!open)} style={[ui.row, css.festival, { paddingHorizontal: small ? 7 : 12 }]}>
        {!small && <Triangle size={18} strokeWidth={3} color={color.accent} style={{ transform: [{ rotate: '180deg' }] }} />}
        <View style={{ flex: 1 }}>
          <Label numberOfLines={1} adjustsFontSizeToFit style={[s.small, { color: color.text, fontFamily: fonts.medium }]}>
            {small ? 'Beach, Please!' : 'Beach, Please! 2026'}
          </Label>
          <Label numberOfLines={1} style={{ fontSize: 10, color: '#c4c3ce' }}>{small ? '8 – 12 Jul 2026' : '8 – 12 Jul · Costinești'}</Label>
        </View>
        <ChevronDown size={15} color={color.text} />
      </Press>
      <Press accessibilityLabel="My Rewards" onPress={() => router.push('/missions/store/mine')}
        style={[ui.control, { backgroundColor: '#078abd' }]}>
        <Gift size={23} color="#fff" />
        {active > 0 && <View style={css.count}><Label style={{ color: color.bg, fontSize: 11, fontFamily: fonts.heading }}>{active}</Label></View>}
      </Press>
    </View>
    {open && <View style={[s.panel, { paddingVertical: 2, gap: 0 }]}>
      <Press style={ui.between} onPress={() => toggle(false)}>
        <Label style={[styles.body, { flex: 1, paddingVertical: 12 }]}>Beach, Please! 2026 · Costinești</Label>
        <Check size={18} color={color.accent} />
      </Press>
      <Press style={[ui.line, ui.control]} onPress={() => router.dismissTo('/missions')}><Label style={s.link}>Back to Missions</Label></Press>
    </View>}
    <View style={{ gap: 7 }}>
      <View style={ui.between}>
        <View style={[ui.row, { gap: 9 }]}>
          <ShoppingBag color={color.accent} size={small ? 26 : 33} strokeWidth={2.4} />
          <Label accessibilityRole="header" style={[ui.title, { fontSize: small ? 30 : 35 }]}>Store</Label>
        </View>
        <Press accessibilityLabel="Points and transaction history" style={[ui.row, css.balance]}
          onPress={() => router.push('/missions/wallet')}>
          <Sparkle size={18} color={color.accent} />
          <Label style={[s.amount, { fontSize: small ? 15 : 17 }]}>{guest ? 'Sign in' : points(data.available)}</Label>
        </Press>
      </View>
      <Label style={[styles.body, { color: '#e0dde4', fontSize: small ? 13 : 15 }]}>Redeem your points for gifts, upgrades and discounts.</Label>
    </View>
  </>;
}

function RewardCard({ item, data }: { item: Reward; data: RewardStore }) {
  const reason = useAccount()?.user ? blocked(item, data) : null;
  const tiny = useWindowDimensions().width < 380;
  return <Press onPress={() => router.push({ pathname: '/missions/store/detail', params: { id: item.id } })}
    accessibilityLabel={[item.title, points(item.points), reason || item.remaining + ' left', period(item)].join(', ')}
    style={css.card}>
    <View style={{ width: '100%', aspectRatio: 1.52, overflow: 'hidden' }}>
      <Cover image={item.image} />
      <View style={{ padding: tiny ? 8 : 11 }}><Category category={item.category} /></View>
    </View>
    <View style={{ paddingHorizontal: tiny ? 10 : 13, paddingBottom: 12, gap: 6, flex: 1 }}>
      <Label style={[css.name, { fontSize: tiny ? 15 : 16 }]}>{item.title}</Label>
      <View style={[ui.row, { gap: 5, marginTop: 'auto' }]}>
        <Sparkle size={16} color={color.accent} strokeWidth={2.6} />
        <Label style={[s.amount, { color: color.accent, fontSize: 16 }]}>{points(item.points)}</Label>
      </View>
      <View style={[ui.row, { gap: 4, flexWrap: 'wrap' }]}>
        {!tiny && <CalendarDays size={12} color="#d5d4dd" />}
        <Label style={[s.small, { fontSize: 11 }]}>{period(item)}</Label>
        <Label style={[s.small, { marginLeft: 'auto', fontSize: 11 }]}>{item.remaining.toLocaleString('en-US')} left</Label>
      </View>
      {!!reason && <Label style={[s.small, { color: color.vip }]}>{reason}</Label>}
    </View>
  </Press>;
}

function Catalog({ data }: { data: RewardStore }) {
  const [tab, select] = useState(0);
  const { width } = useWindowDimensions();
  const columns = width >= 930 ? 4 : width >= 670 ? 3 : 2;
  const items = data.items.filter(item => !tab || item.category === types[tab]);
  return <>
    <StoreHeader data={data} />
    <AnimatedTabs mode="missions" tabs={tabs} index={tab} select={select} />
    <View style={[ui.between, { marginVertical: -8 }]}>
      {data.demo ? <Label style={[s.demo, { textAlign: 'left', flex: 1 }]}>Demo offers · No festival entry</Label> :
        <View style={ui.row}><MapPin size={14} color={color.secondary} /><Label style={styles.small}>Costinești</Label></View>}
      <Press style={[ui.control, { flexDirection: 'row', gap: 6 }]} onPress={() => router.push('/missions/store/mine')}>
        <Gift color={color.accent} size={15} /><Label style={s.link}>My Rewards</Label>
      </Press>
    </View>
    {!items.length ? <Empty text={tab ? 'No offers in this category yet.' : 'No rewards are available at this festival yet.'}
      action={tab ? 'Show all rewards' : 'Back to Missions'} onPress={() => tab ? select(0) : router.dismissTo('/missions')} /> :
    <Rise key={tab}>
      {Array.from({ length: Math.ceil(items.length / columns) }, (_, row) =>
        <View key={row} style={{ flexDirection: 'row', gap: 12, alignItems: 'stretch' }}>
          {Array.from({ length: columns }, (_, col) => {
            const item = items[row * columns + col];
            return item ? <RewardCard key={item.id} item={item} data={data} /> : <View key={col} style={{ flex: 1 }} />;
          })}
        </View>)}
    </Rise>}
  </>;
}

export default function Store() {
  const state = useStore({ watch: true });
  return <StorePage state={state}>{state.data && <Catalog data={state.data} />}</StorePage>;
}

const css = StyleSheet.create({
  festival: { flex: 1, minHeight: 45, borderRadius: 25, borderWidth: 1, borderColor: '#3b3b44', backgroundColor: '#15151a' },
  balance: { minHeight: 38, paddingHorizontal: 12, borderWidth: 1.4, borderColor: color.accent, borderRadius: 25 },
  count: { ...ui.center, position: 'absolute', right: -3, top: -3, minWidth: 17, height: 17, borderRadius: 12, backgroundColor: color.accent },
  card: { flex: 1, minWidth: 0, alignItems: 'stretch', justifyContent: 'flex-start', borderRadius: 21,
    borderWidth: 1, borderColor: '#34343d', overflow: 'hidden', backgroundColor: '#16161b' },
  name: { fontFamily: fonts.heading, letterSpacing: -0.55, lineHeight: 19, marginTop: 8 },
});
