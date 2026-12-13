import { useCallback, useState } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { BadgeCheck, CalendarDays, Check, ChevronDown, ChevronRight, Flag, PanelsTopLeft, Tag } from 'lucide-react-native';
import { USE_MOCKS } from '../../../src/api';
import { AnimatedTabs, Press } from '../../../src/components/AnimatedTabs';
import { Label, Pending, Wordmark } from '../../../src/components/UI';
import { MissionCard } from '../../../src/missions/MissionCards';
import { MissionProgress } from '../../../src/missions/MissionProgress';
import { useObjectives } from '../../../src/missions/MissionProvider';
import { CreditCounter, CreditsIcon, LinkRow, Notice, TikTokMark } from '../../../src/missions/Shared';
import { filters } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { useStore } from '../../../src/missions/store/useStore';
import { Rise } from '../../../src/player/Media';
import { color, fonts, ui } from '../../../src/theme';

const tabs = filters.map(label => ({ label }));

function Hero() {
  const [open, setOpen] = useState(false);
  useFocusEffect(useCallback(() => () => setOpen(false), []));
  return <View style={{ marginHorizontal: -17, paddingHorizontal: 18, paddingTop: 14, paddingBottom: 23, gap: 21 }}>
    <Image source={require('../../../src/missions/assets/night.jpg')} style={styles.image} />
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#07030b25' }]} />
    <View style={ui.between}>
      <Wordmark textOnly compact />
      <Press accessibilityLabel="Choose festival" accessibilityState={{ expanded: open }}
        style={[ui.row, { backgroundColor: '#130e19e8', borderRadius: 20, minHeight: 35, paddingHorizontal: 11,
          gap: 5, borderColor: color.rim, borderWidth: 1 }]} onPress={() => setOpen(!open)}>
        <CalendarDays size={14} color={color.text} />
        <Label style={styles.tag}>Beach, Please! 2026</Label>
        <ChevronDown size={14} color={color.text} />
      </Press>
    </View>
    <View style={{ gap: 4 }}>
      <Label accessibilityRole="header" style={[ui.title, { fontSize: 39, letterSpacing: -1.6 }]}>Missions</Label>
      <Label style={{ fontSize: 14, lineHeight: 19, textShadowColor: '#000', textShadowRadius: 4 }}>Capture the festival. Earn credits.{'\n'}Share your moments on TikTok.</Label>
    </View>
    {open && <View style={[styles.panel, { position: 'absolute', top: 54, right: 18, gap: 3, paddingVertical: 6, zIndex: 2 }]}>
      <Press onPress={() => setOpen(false)} style={[ui.between, { minHeight: 49 }]}>
        <View><Label style={styles.tag}>Beach, Please! 2026</Label><Label style={styles.small}>8 – 12 Jul · Costinești</Label></View>
        <Check size={16} color={color.accent} />
      </Press>
      <Press style={[ui.row, ui.line, { height: 43 }]} onPress={() => { setOpen(false); router.push('/organizer'); }}>
        <PanelsTopLeft size={16} color={color.text} /><Label style={styles.small}>Organizer dashboard</Label>
      </Press>
    </View>}
  </View>;
}

function Summary() {
  const { list, signedOut } = useObjectives();
  const { data } = useStore({ earnings: list?.points });
  const linked = list?.tiktok.connected;
  const narrow = useWindowDimensions().width < 375;
  const tile = [styles.surface, ui.row, { height: 70, paddingHorizontal: narrow ? 9 : 10, gap: narrow ? 6 : 7 }];
  return <View style={[ui.row, { marginTop: -23 }]}>
    <Press accessibilityLabel="Rewards Store" accessibilityHint={signedOut ? 'Browse offers' : data && data.available + ' points'}
      style={[...tile, { flex: 1.2 }]} onPress={() => router.push('/missions/store')}>
      <CreditsIcon size={narrow ? 25 : 33} />
      <View style={{ flex: 1 }}>
        {data && !signedOut ? <CreditCounter value={data.available} /> : <Label style={styles.section}>{signedOut ? 'Store' : '—'}</Label>}
        <Label style={styles.small}>{signedOut ? 'Browse offers' : data?.demo ? 'Store · Demo pts' : 'Store · Points'}</Label>
      </View>
      {!narrow && <ChevronRight color={color.secondary} size={15} />}
    </Press>
    <Press accessibilityLabel="TikTok account" onPress={() => router.push('/missions/tiktok')} style={[...tile, { flex: 1 }]}>
      <View style={[styles.circle, { backgroundColor: '#050505', width: narrow ? 29 : 36 }]}><TikTokMark size={narrow ? 19 : 23} /></View>
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>TikTok</Label>
        <Label numberOfLines={1} adjustsFontSizeToFit style={[styles.tag, { color: linked ? color.accent : color.vip }]}>
          {signedOut ? 'Sign in' : !list ? '—' : linked ? USE_MOCKS ? 'Demo linked' : 'Connected' : 'Connect'}
        </Label>
      </View>
      {!narrow && (linked ? <BadgeCheck fill={color.accent} color={color.bg} size={16} /> : <ChevronRight size={15} color={color.text} />)}
    </Press>
  </View>;
}

export default function Missions() {
  const { items, list, local, error, reload, signedOut } = useObjectives();
  const [filter, select] = useState(0);
  const [sponsored, toggle] = useState(false);
  const rows = items.filter(item => (!filter || item.group === filters[filter]) &&
    (!sponsored || (item.kind === 'tiktok' && item.challenge.brand)))
    .sort((a, b) => filters.indexOf(a.group) - filters.indexOf(b.group));
  const featured = !filter && rows.find(row => row.status === 'Available');
  const visible = featured ? [featured, ...rows.filter(row => row !== featured)] : rows;
  const complete = items.filter(item => item.group === 'Completed').length;
  const narrow = useWindowDimensions().width < 426;
  const loading = (!local.items && !local.error) || (!error && !list);
  return <ScrollView style={ui.fill} contentContainerStyle={[styles.page, { gap: 14 }]} showsVerticalScrollIndicator={false}
    refreshControl={<RefreshControl refreshing={local.refreshing} onRefresh={reload} tintColor={color.accent} />}>
    <Hero />
    <Summary />
    {signedOut && <LinkRow label="Sign in for TikTok missions" onPress={() => router.push('/profile')} />}
    {!!local.error && <Notice retry={reload}>{local.error}</Notice>}
    {!!error && <Notice retry={reload}>{error}</Notice>}
    <View style={[ui.row, { gap: 12 }]}>
      <View style={{ flex: 1 }}><MissionProgress completed={complete} total={items.length} /></View>
      {!!list?.items.some(c => c.brand) && <Press accessibilityLabel="Sponsored" accessibilityState={{ selected: sponsored }}
        style={[ui.row, styles.badge, { gap: 5, borderWidth: 1, borderColor: sponsored ? '#da86ff' : '#403d47',
          backgroundColor: sponsored ? '#48285b' : '#18171b', minHeight: 30 }]} onPress={() => toggle(!sponsored)}>
        <Tag color={color.vip} size={13} /><Label style={styles.tag}>Sponsored</Label>
      </Press>}
    </View>
    <AnimatedTabs mode={narrow ? 'filters' : 'missions'} tabs={tabs} index={filter} select={select} />
    {loading && !items.length ? <Pending retry={reload} /> : <Rise key={filter + '-' + sponsored}>
      {visible.map(item => <MissionCard key={item.key} item={item} featured={item === featured} />)}
      {!visible.length && <View style={[styles.panel, ui.center, { marginTop: 14, paddingVertical: 32 }]}>
        <Flag color={color.vip} size={25} />
        <Label style={styles.section}>{sponsored ? 'No matching sponsors' :
          ['No missions yet', 'No missions in progress', 'Nothing in review', 'No completed missions yet'][filter]}</Label>
        <LinkRow label={filter || sponsored ? 'Discover missions' : 'Refresh'}
          onPress={() => { if (!filter && !sponsored) reload(); select(0); toggle(false); }} />
      </View>}
    </Rise>}
  </ScrollView>;
}
