import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Image, Platform, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Check, Pencil, Plus, ScanLine } from 'lucide-react-native';
import type { Reward, RewardImage, RewardOffer, Voucher } from '../../../contract/types';
import { consumeVoucher, getManagedRewards, inspectVoucher, saveReward } from '../../src/api';
import { Press } from '../../src/components/AnimatedTabs';
import { CodeCamera } from '../../src/components/CodeCamera';
import { Label, Pending } from '../../src/components/UI';
import { message } from '../../src/missions/model';
import { Notice } from '../../src/missions/Shared';
import { categories, points } from '../../src/missions/store/model';
import { photos, s, StoreAction } from '../../src/missions/store/StoreUI';
import { useStore } from '../../src/missions/store/useStore';
import { styles } from '../../src/missions/styles';
import { color, fonts, ui } from '../../src/theme';

function Validation({ onUsed }: { onUsed: () => void }) {
  const [code, setCode] = useState('');
  const [camera, scan] = useState(false);
  const [ticket, setTicket] = useState<Omit<Voucher, 'code'>>();
  const [error, fail] = useState('');
  const [used, done] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function check(value: string, use = false) {
    if (sending.current || !value.trim() || (use && ticket?.status !== 'active')) return;
    sending.current = true;
    setBusy(true);
    fail('');
    done('');
    scan(false);
    setCode(value.trim());
    try {
      if (use) {
        await consumeVoucher(value.trim());
        done(ticket!.title + ' · Marked used');
        setCode('');
        setTicket(undefined);
        onUsed();
      } else setTicket(await inspectVoucher(value.trim()));
    } catch (e) { fail(message(e)); setTicket(undefined); }
    finally { sending.current = false; setBusy(false); }
  }

  return <View style={s.panel}>
    <Label style={styles.section}>Validate a voucher</Label>
    {Platform.OS === 'web' && <StoreAction secondary label={camera ? 'Close camera' : 'Scan QR code'} icon={ScanLine}
      disabled={busy} onPress={() => { scan(!camera); setTicket(undefined); done(''); fail(''); }} />}
    {camera && <View style={{ maxWidth: 350, width: '100%', alignSelf: 'center' }}>
      <CodeCamera onCode={value => check(value)} />
    </View>}
    <TextInput value={code} onChangeText={value => { setTicket(undefined); setCode(value); done(''); fail(''); }}
      autoCorrect={false} autoCapitalize="none" editable={!busy} maxLength={100} accessibilityLabel="Voucher code"
      placeholder="Paste voucher code" placeholderTextColor={color.secondary} style={css.field} />
    {ticket && <View style={{ gap: 7 }}>
      <Label style={styles.section}>{ticket.title} · {ticket.status}</Label>
      <Label style={styles.body}>{ticket.location} · Valid until {new Date(ticket.endsAt).toLocaleString()}</Label>
      <Label style={styles.body}>{ticket.conditions}</Label>
    </View>}
    {error ? <Notice>{error}</Notice> : null}
    {used ? <Label accessibilityLiveRegion="polite" style={s.link}>{used}</Label> : null}
    {ticket?.status === 'active' ? <StoreAction disabled={busy} icon={Check} label="Mark as used" onPress={() => check(code, true)} /> :
      <StoreAction disabled={busy || !code.trim()} label="Check voucher" onPress={() => check(code)} />}
  </View>;
}

const fields = [
  ['title', 'Reward name'], ['description', 'Description'], ['benefits', 'Benefits · one per line'],
  ['conditions', 'Conditions'], ['location', 'Redemption location'], ['points', 'Points cost'],
  ['capacity', 'Total stock, including issued vouchers'], ['perUser', 'Limit per attendee'],
  ['minClaims', 'Minimum verified missions'], ['startsAt', 'Starts · UTC (YYYY-MM-DD HH:mm)'],
  ['endsAt', 'Ends · UTC (YYYY-MM-DD HH:mm)'],
] as const;
function dateText(value?: string) {
  return value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '';
}
function utc(text: string) {
  const date = new Date(text.trim().replace(' ', 'T') + ':00Z');
  if (Number.isNaN(date.valueOf()) || dateText(date.toISOString()) !== text.trim()) throw new Error('Use YYYY-MM-DD HH:mm for both UTC dates.');
  return date.toISOString();
}

function Editor({ reward, close, saved }: { reward?: Reward; close: () => void; saved: () => void }) {
  const [values, set] = useState({
    title: reward?.title ?? '', description: reward?.description ?? '', benefits: reward?.benefits.join('\n') ?? '',
    conditions: reward?.conditions ?? '', location: reward?.location ?? '', points: String(reward?.points ?? ''),
    capacity: String(reward?.capacity ?? ''), perUser: String(reward?.perUser ?? 1), minClaims: String(reward?.minClaims ?? 0),
    startsAt: dateText(reward?.startsAt), endsAt: dateText(reward?.endsAt),
  });
  const [category, choose] = useState<RewardOffer['category']>(reward?.category ?? 'freebie');
  const [image, select] = useState<RewardImage>(reward?.image ?? 'cup');
  const [active, toggle] = useState(reward?.active ?? false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  async function submit() {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      const { benefits, startsAt, endsAt, points, capacity, perUser, minClaims } = values;
      if (![points, capacity, perUser, minClaims].every(v => /^\d+$/.test(v.trim()))) {
        throw new Error('Enter whole numbers for cost, stock and limits.');
      }
      await saveReward({ ...values, category, image, active, benefits: benefits.split('\n').map(s => s.trim()).filter(Boolean),
        points: Number(points), capacity: Number(capacity), perUser: Number(perUser), minClaims: Number(minClaims),
        startsAt: utc(startsAt), endsAt: utc(endsAt) }, reward);
      saved();
    } catch (e) { fail(message(e)); }
    finally { setBusy(false); }
  }
  return <View style={s.panel}>
    <View style={ui.between}>
      <Label style={styles.section}>{reward ? 'Edit reward' : 'Create reward'}</Label>
      <Press style={ui.control} disabled={busy} onPress={close}><Label style={styles.body}>Cancel</Label></Press>
    </View>
    <View style={[ui.row, { flexWrap: 'wrap' }]}>
      {(Object.keys(categories) as RewardOffer['category'][]).map(key =>
        <Press key={key} accessibilityState={{ selected: key === category }} style={[css.option, key === category && css.selected]}
          onPress={() => choose(key)}><Label>{categories[key]}</Label></Press>)}
    </View>
    <Label style={s.small}>Cover image</Label>
    <View style={[ui.row, { flexWrap: 'wrap' }]}>
      {(Object.keys(photos) as RewardImage[]).map(key => <Press key={key} accessibilityLabel={'Choose ' + key + ' photo'}
        accessibilityState={{ selected: image === key }} onPress={() => select(key)}
        style={[css.photo, image === key && css.selected]}>
        <Image source={photos[key]} style={{ width: 76, height: 50 }} />
      </Press>)}
    </View>
    {fields.map(([key, label]) => <View key={key} style={{ gap: 5 }}>
      <Label style={s.small}>{label}</Label>
      <TextInput accessibilityLabel={label} value={values[key]} style={css.field}
        multiline={['description', 'conditions', 'benefits'].includes(key)}
        onChangeText={text => set(old => ({ ...old, [key]: text }))} />
    </View>)}
    <View style={ui.between}>
      <Label>Active in Store</Label>
      <Switch accessibilityLabel="Active in Store" value={active} onValueChange={toggle} trackColor={{ true: color.accent }} />
    </View>
    {!!error && <Notice>{error}</Notice>}
    <StoreAction label={busy ? 'Saving…' : 'Save reward'} disabled={busy} onPress={submit} />
  </View>;
}

export default function OrganizerRewards() {
  const { data, signedOut, error, refresh } = useStore();
  const organizer = data?.role === 'organizer';
  const [items, rows] = useState<Reward[]>();
  const [editing, edit] = useState<Reward | 'new'>();
  const [warning, warn] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const load = useCallback(async () => {
    if (!organizer) return;
    warn('');
    try { rows((await getManagedRewards()).items); }
    catch (e) { warn(message(e)); }
  }, [organizer]);
  useEffect(() => { void load(); }, [load]);
  if (signedOut || data?.role === 'attendee') return <View style={[ui.fill, ui.center]}><Label>Staff sign-in required.</Label></View>;
  if (!data) return <Pending error={error} retry={refresh} />;
  return <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { paddingTop: 24, maxWidth: 840 }]}>
    <Label accessibilityRole="header" style={ui.title}>Rewards</Label>
    {editing && organizer ? <Editor reward={editing === 'new' ? undefined : editing}
      close={() => edit(undefined)} saved={() => { edit(undefined); void load(); scroll.current?.scrollTo({ y: 0 }); }} /> : <>
      <Validation onUsed={load} />
      {organizer && <>
        <View style={ui.between}>
          <Label style={styles.section}>Inventory</Label>
          <Press style={ui.control} onPress={load}><Label style={s.link}>Refresh</Label></Press>
        </View>
        <StoreAction icon={Plus} label="New reward" onPress={() => { edit('new'); scroll.current?.scrollTo({ y: 0 }); }} />
        {warning ? <Notice retry={load}>{warning}</Notice> : !items ? <Pending retry={load} /> :
          !items.length && <Label style={styles.body}>No offers yet. Create one to open the Store.</Label>}
        {items?.map(item => <Press key={item.id} accessibilityLabel={'Edit ' + item.title} style={[s.panel, ui.row]}
          onPress={() => { edit(item); scroll.current?.scrollTo({ y: 0 }); }}>
          <Image source={photos[item.image]} style={{ width: 72, height: 66, borderRadius: 12 }} />
          <View style={{ flex: 1, gap: 4 }}>
            <Label style={styles.section}>{item.title}</Label>
            <Label style={styles.body}>{item.active ? 'Active' : 'Inactive'} · {points(item.points)} · {item.location}</Label>
            <Label style={s.small}>{item.remaining} left · {item.capacity - item.remaining} issued · {item.used} used</Label>
          </View>
          <Pencil size={18} color={color.accent} />
        </Press>)}
      </>}
    </>}
  </ScrollView>;
}

const css = StyleSheet.create({
  field: { minHeight: 46, backgroundColor: color.bg, borderRadius: 12, borderWidth: 1, borderColor: '#4a4b50',
    paddingHorizontal: 13, paddingVertical: 11, color: color.text, fontSize: 15, fontFamily: fonts.body },
  option: { minHeight: 44, paddingHorizontal: 14, borderRadius: 24, borderWidth: 1, borderColor: '#464649' },
  photo: { borderWidth: 2, borderColor: 'transparent', borderRadius: 13, overflow: 'hidden' },
  selected: { borderColor: color.accent, backgroundColor: '#252e18' },
});
