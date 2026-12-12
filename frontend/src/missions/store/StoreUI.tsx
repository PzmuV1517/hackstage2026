import type { ReactNode } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { router } from 'expo-router';
import { ChevronLeft, ChevronRight, Crown, Gift, ShoppingBag, Sparkle, type LucideIcon } from 'lucide-react-native';
import type { RewardCategory, RewardImage } from '../../../../contract/types';
import { Press } from '../../components/AnimatedTabs';
import { Label } from '../../components/UI';
import { ProfileForm } from '../../player/ProfileForm';
import { color, fonts, ui } from '../../theme';
import { Notice } from '../Shared';
import { styles } from '../styles';
import { categories, points } from './model';
import { useStore } from './useStore';

export const photos: Record<RewardImage, ImageSourcePropType> = {
  cup: require('../assets/festival-cup.jpg'),
  lane: require('../assets/fast-lane.jpg'),
  food: require('../assets/festival-food.jpg'),
  hoodie: require('../assets/festival-hoodie.jpg'),
  soda: require('../assets/festival-soda.jpg'),
  vip: require('../assets/festival-vip.jpg'),
  squad: require('../assets/squad.jpg'),
  stage: require('../assets/stage.jpg'),
  night: require('../assets/night.jpg'),
  stand: require('../assets/stand.jpg'),
};

export function Category({ category }: { category: RewardCategory }) {
  const tint = category === 'discount' ? color.accent : '#efafff';
  const Icon = category === 'discount' ? Sparkle : category === 'freebie' ? Gift : Crown;
  return <View style={[s.badge, { borderColor: tint + 'cc' }]}>
    <Icon color={tint} size={13} strokeWidth={2.2} />
    <Label style={[s.small, { color: tint, fontFamily: fonts.medium }]}>{categories[category]}</Label>
  </View>;
}

export function StoreAction({ label, onPress, disabled, icon: Icon, secondary }: {
  label: string; onPress: () => void; disabled?: boolean; icon?: LucideIcon; secondary?: boolean;
}) {
  const tint = disabled ? '#bcbac6' : secondary ? color.text : color.bg;
  return <Press accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    style={[ui.row, s.action, secondary && { backgroundColor: 'transparent', borderColor: '#77767d', borderWidth: 1 },
      disabled && { backgroundColor: '#29292f' }]} onPress={onPress}>
    {Icon && <Icon size={20} color={tint} />}
    <Label style={{ color: tint, fontSize: 16, fontFamily: fonts.heading, textAlign: 'center', flexShrink: 1 }}>{label}</Label>
  </Press>;
}

export function Line({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <View style={[ui.row, { gap: 12 }]}>
    <Icon color={color.text} size={17} />
    <Label style={[styles.body, { color: '#e8e7ed', flex: 1 }]}>{children}</Label>
  </View>;
}

export function Empty({ text, action = 'Back to Store', onPress = () => router.dismissTo('/missions/store') }: {
  text: string; action?: string; onPress?: () => void;
}) {
  return <View style={[ui.center, s.panel, { padding: 28 }]}>
    <Gift color={color.vip} size={28} />
    <Label style={[styles.body, { textAlign: 'center' }]}>{text}</Label>
    <Press onPress={onPress} style={ui.control}><Label style={s.link}>{action}</Label></Press>
  </View>;
}

function Skeleton() {
  return <View accessibilityLabel="Loading rewards" style={{ gap: 18 }}>
    {[58, 42, 190, 190].map((height, i) => <View key={i} style={ui.row}>
      {Array.from({ length: i > 1 ? 2 : 1 }, (_, j) =>
        <View key={j} style={[s.panel, { flex: 1, height, opacity: 0.75 }]} />)}
    </View>)}
  </View>;
}

export function StorePage({ state, title, back, children }: {
  state: ReturnType<typeof useStore>; title?: string; back?: () => void; children: ReactNode;
}) {
  const { data, signedOut, error, refresh } = state;
  return <ScrollView style={ui.fill} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
    refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} tintColor={color.accent} />}
    contentContainerStyle={[styles.page, { paddingTop: 12, gap: 14, maxWidth: title ? 550 : 960 }]}>
    {(title || !data) && <View style={ui.between}>
      <Press accessibilityLabel="Back" style={ui.control} onPress={back ?? (() =>
        router.canDismiss() ? router.back() : router.replace('/missions'))}>
        <ChevronLeft size={25} color={color.text} />
      </Press>
      <Label accessibilityRole="header" style={styles.section}>{title || 'Store'}</Label>
      <View style={{ width: 44 }}>{data?.demo && <Label style={s.demo}>DEMO</Label>}</View>
    </View>}
    {signedOut ? <ProfileForm /> : error ? <Notice retry={refresh}>{error}</Notice> : data ? children : <Skeleton />}
  </ScrollView>;
}

export function StoreLink() {
  const { data } = useStore();
  return <Press accessibilityLabel="Rewards Store" style={[s.panel, ui.row, { padding: 14 }]}
    onPress={() => router.push('/missions/store')}>
    <ShoppingBag size={24} color={color.accent} />
    <Label style={[styles.section, { fontSize: 17, flex: 1 }]}>Store</Label>
    {!!data && <Label style={s.link}>{data.demo ? 'Demo · ' : ''}{points(data.available)}</Label>}
    <ChevronRight color={color.text} size={18} />
  </Press>;
}

export function Cover({ image }: { image: RewardImage }) {
  return <Image source={photos[image]} resizeMode="cover" style={styles.image} />;
}

export const s = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: '#35353d', backgroundColor: '#16161b', borderRadius: 22, padding: 17, gap: 13 },
  action: { backgroundColor: color.accent, minHeight: 52, borderRadius: 30, paddingHorizontal: 15, paddingVertical: 11 },
  badge: { ...ui.row, gap: 5, borderWidth: 1, backgroundColor: '#09090ce8', borderRadius: 30,
    paddingHorizontal: 9, paddingVertical: 5, alignSelf: 'flex-start' },
  small: { color: '#d8d6df', fontSize: 12, lineHeight: 16 },
  link: { fontFamily: fonts.medium, fontSize: 14, color: color.accent },
  demo: { fontSize: 11, fontFamily: fonts.medium, color: '#dfabfa', textAlign: 'center' },
  amount: { fontFamily: fonts.heading, fontSize: 19, color: color.text, letterSpacing: -0.5 },
});
