import { Image, View } from 'react-native';
import { router } from 'expo-router';
import { BadgeCheck, ChevronRight, Coins, Eye, Trophy } from 'lucide-react-native';
import { Press } from '../../../src/components/AnimatedTabs';
import { Label } from '../../../src/components/UI';
import { useObjectives } from '../../../src/missions/MissionProvider';
import { CreditCounter, CreditsIcon, DemoNote, Missing, Notice, number, Page } from '../../../src/missions/Shared';
import { socialObjective } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { Rise } from '../../../src/player/Media';
import { color, fonts, ui } from '../../../src/theme';

export default function Wallet() {
  const { list, error, refresh } = useObjectives();
  if (!list) return <Page title="Credits Wallet"><Missing error={error} accountRequired /></Page>;
  const verified = list.items.flatMap(c => c.claim?.status === 'passed' ? [{ mission: c, claim: c.claim }] : []);
  const sum = (field: 'points' | 'viewPoints' | 'views') =>
    verified.reduce((total, entry) => total + entry.claim[field], 0);
  const stats = [
    { label: 'Verified posts', value: verified.length, icon: BadgeCheck },
    { label: 'Mission rewards', value: sum('points'), icon: Trophy },
    { label: 'TikTok views', value: sum('views'), icon: Eye },
    { label: 'View credits', value: sum('viewPoints'), icon: Coins },
  ];
  return <Page title="Credits Wallet">
    {!!error && <Notice retry={refresh}>{error}</Notice>}
    <Rise>
      <View style={[styles.surface, ui.row, { gap: 18, padding: 21, backgroundColor: '#191b12', borderColor: '#42472f',
        boxShadow: 'inset 0px 0px 36px #a5cd2c0e' }]}>
        <CreditsIcon size={48} />
        <View style={{ flex: 1, gap: 3 }}>
          <CreditCounter large value={list.points} />
          <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>Total credits</Label>
        </View>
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
      <DemoNote>Example credits and activity. Only verified posts count toward rewards.</DemoNote>
    </Rise>
    <View style={{ gap: 12 }}>
      <Label style={styles.section}>Reward history</Label>
      {verified.map(({ mission, claim }, index) => <Rise key={mission.id} delay={Math.min(index + 1, 5) * 55}>
        <Press accessibilityLabel={'View reward · ' + mission.title} onPress={() =>
          router.push({ pathname: '/missions/verification', params: { challengeId: mission.id } })}
          style={[styles.surface, { alignItems: 'stretch', padding: 14, gap: 13 }]}>
          <View style={[ui.row, { gap: 12 }]}>
            <Image source={socialObjective(mission).image} style={{ height: 54, width: 54, borderRadius: 12 }} />
            <View style={{ flex: 1, gap: 4 }}>
              <Label style={{ fontFamily: fonts.heading, fontSize: 16, lineHeight: 19 }}>{mission.title}</Label>
              <Label style={styles.small}>Verified · {number(claim.views)} views</Label>
            </View>
            <Label style={[styles.section, { color: color.accent, fontSize: 18 }]}>+{number(claim.points + claim.viewPoints)}</Label>
            <ChevronRight color={color.secondary} size={15} />
          </View>
          <View style={[ui.line, ui.between, { paddingTop: 11 }]}>
            <Label style={styles.small}>Mission  +{number(claim.points)}</Label>
            <Label style={styles.small}>Views  +{number(claim.viewPoints)}</Label>
          </View>
        </Press>
      </Rise>)}
      {!verified.length && <Label style={styles.body}>Rewards will appear here when a TikTok submission passes verification.</Label>}
    </View>
  </Page>;
}
