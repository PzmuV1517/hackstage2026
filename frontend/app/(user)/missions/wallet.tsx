import { Image, View } from 'react-native';
import { router } from 'expo-router';
import { BadgeCheck, ChevronRight, Coins, Eye, Gift, ShoppingBag, Trophy } from 'lucide-react-native';
import { Press } from '../../../src/components/AnimatedTabs';
import { Label } from '../../../src/components/UI';
import { useObjectives } from '../../../src/missions/MissionProvider';
import { CreditCounter, CreditsIcon, DemoNote, Missing, Notice, number, Page } from '../../../src/missions/Shared';
import { socialObjective } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { useStore } from '../../../src/missions/store/useStore';
import { points } from '../../../src/missions/store/model';
import { Rise } from '../../../src/player/Media';
import { color, fonts, ui } from '../../../src/theme';

export default function Wallet() {
  const { list, error, refresh } = useObjectives();
  const store = useStore({ earnings: list?.points });
  if (!list) return <Page title="Credits Wallet"><Missing error={error} accountRequired /></Page>;
  const verified = list.items.flatMap(c => c.claim?.status === 'passed' ? [{ mission: c, claim: c.claim }] : []);
  const sum = (field: 'points' | 'viewPoints' | 'views') =>
    verified.reduce((total, entry) => total + entry.claim[field], 0);
  const stats = [
    { label: 'Verified missions', value: verified.length, icon: BadgeCheck },
    { label: 'Mission rewards', value: sum('points'), icon: Trophy },
    { label: 'TikTok views', value: sum('views'), icon: Eye },
    { label: 'View credits', value: sum('viewPoints'), icon: Coins },
  ];
  return <Page title="Credits Wallet">
    {!!error && <Notice retry={refresh}>{error}</Notice>}
    {!!store.error && <Notice retry={store.refresh}>{store.error}</Notice>}
    <Rise>
      <View style={[styles.surface, ui.row, { gap: 18, padding: 21, backgroundColor: '#191b12', borderColor: '#42472f',
        boxShadow: 'inset 0px 0px 36px #a5cd2c0e' }]}>
        <CreditsIcon size={48} />
        <View style={{ flex: 1, gap: 3 }}>
          <CreditCounter large value={store.data?.available ?? list.points} />
          <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>{store.data ? 'Available points' : 'Total earned'}</Label>
          {store.data && <Label style={styles.small}>{number(store.data.earned)} earned · {number(store.data.spent)} spent</Label>}
        </View>
        <Press style={ui.control} onPress={() => router.push('/missions/store')}>
          <ShoppingBag size={23} color={color.accent} /><Label style={styles.small}>Store</Label>
        </Press>
      </View>
      <View style={[styles.surface, { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 5 }]}>
        {stats.map(({ label, value, icon: Icon }, index) => <View key={label} style={[ui.row, {
          width: '50%', paddingHorizontal: 14, paddingVertical: 14, gap: 10,
          borderColor: '#322f36', borderTopWidth: index > 1 ? 1 : 0, borderLeftWidth: index % 2,
        }]}>
          <Icon color={color.vip} size={20} />
          <View style={{ flex: 1 }}>
            <Label style={[styles.section, ui.number]}>{number(value)}</Label>
            <Label style={styles.small}>{label}</Label>
          </View>
        </View>)}
      </View>
      <DemoNote>Example credits and activity. Store previews stay on this device.</DemoNote>
    </Rise>
    <View style={{ gap: 12 }}>
      <View style={ui.between}>
        <Label style={styles.section}>Reward history</Label>
        <Press style={ui.control} onPress={() => router.push('/missions/store/mine')}>
          <Label style={{ color: color.accent }}>My Rewards</Label>
        </Press>
      </View>
      {store.data?.vouchers.map(ticket => <Press key={ticket.id} style={[styles.surface, ui.row, { padding: 14 }]}
        onPress={() => router.push({ pathname: '/missions/store/mine', params: { status: ticket.status } })}>
        <Gift color={color.vip} size={22} />
        <View style={{ flex: 1 }}>
          <Label style={{ fontFamily: fonts.medium }}>{ticket.title}</Label>
          <Label style={styles.small}>{new Date(ticket.issuedAt).toLocaleDateString('en-GB')} · {ticket.status}</Label>
        </View>
        <Label style={{ fontFamily: fonts.heading }}>−{points(ticket.points)}</Label>
      </Press>)}
      {verified.map(({ mission, claim }, index) => <Rise key={mission.id} delay={Math.min(index + 1, 5) * 55}>
        <Press accessibilityLabel={'View reward · ' + mission.title} onPress={() =>
          router.push({ pathname: mission.kind === 'qr' ? '/missions/detail' : '/missions/verification', params: { challengeId: mission.id } })}
          style={[styles.surface, { alignItems: 'stretch', padding: 14, gap: 13 }]}>
          <View style={[ui.row, { gap: 12 }]}>
            <Image source={socialObjective(mission).image} style={{ height: 54, width: 54, borderRadius: 12 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Label style={{ fontFamily: fonts.heading, fontSize: 16, lineHeight: 19 }}>{mission.title}</Label>
              <Label style={styles.small}>{mission.kind === 'qr' ? 'QR verified' : 'Verified · ' + number(claim.views) + ' views'}</Label>
            </View>
            <Label style={[styles.section, { color: color.accent, fontSize: 18 }]}>+{number(claim.points + claim.viewPoints)}</Label>
            <ChevronRight color={color.secondary} size={15} />
          </View>
          <View style={[ui.line, ui.between, { paddingTop: 11 }]}>
            <Label style={styles.small}>Mission  +{number(claim.points)}</Label>
            {mission.kind !== 'qr' && <Label style={styles.small}>Views  +{number(claim.viewPoints)}</Label>}
          </View>
        </Press>
      </Rise>)}
      {!verified.length && <Label style={styles.body}>Points will appear here when a mission passes verification.</Label>}
    </View>
  </Page>;
}
