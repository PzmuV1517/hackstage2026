import { useEffect, type ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, ChevronRight, Coins, RotateCw, Sparkles } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';
import { USE_MOCKS } from '../api';
import { Press } from '../components/AnimatedTabs';
import { Label, Pending } from '../components/UI';
import { ProfileForm } from '../player/ProfileForm';
import { color, fonts, ui } from '../theme';
import { useObjectives } from './MissionProvider';
import { styles } from './styles';
import { tiktokMark } from './tiktokMark';

export const number = (value: number) => value.toLocaleString('en-US');

export function TikTokMark({ size = 22 }) {
  return <SvgXml xml={tiktokMark} height={size} width={size * 0.89} />;
}

export function Notice({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return <View style={[ui.row, { backgroundColor: '#391920', padding: 13, borderRadius: 14 }]}>
    <Label accessibilityRole="alert" style={[styles.body, { color: '#ffb9c1', flex: 1 }]}>{children}</Label>
    {retry && <Press accessibilityLabel="Try again" onPress={retry} style={styles.circle}>
      <RotateCw color={color.text} size={17} />
    </Press>}
  </View>;
}

export function DemoNote({ children }: { children: ReactNode }) {
  if (!USE_MOCKS) return null;
  return <View style={[ui.row, { paddingVertical: 3 }]}>
    <Sparkles size={14} color={color.vip} />
    <Label style={[styles.small, { flex: 1, color: '#d3b5f7' }]}>Demo · {children}</Label>
  </View>;
}

export function Missing({ error, accountRequired }: { error?: string; accountRequired?: boolean }) {
  const { reload, signedOut } = useObjectives();
  return accountRequired && signedOut ? <ProfileForm /> : <Pending error={error} retry={reload} />;
}

export function Page({ title, children, fromMap }: {
  title: string; children: ReactNode; fromMap?: boolean;
}) {
  const { reload, local } = useObjectives();
  function back() {
    if (fromMap) router.navigate('/map');
    else if (router.canDismiss()) router.back();
    else router.replace('/missions');
  }
  return <ScrollView style={ui.fill} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={local.refreshing} onRefresh={reload} tintColor={color.accent} />}>
    <View style={[ui.row, { marginTop: 9, marginBottom: -4 }]}>
      <Press accessibilityLabel="Back" onPress={back} style={[ui.control, { marginLeft: -9 }]}>
        <ArrowLeft size={22} color={color.text} />
      </Press>
      <Label accessibilityRole="header" style={[styles.title, { fontSize: 22, flex: 1 }]}>{title}</Label>
      {USE_MOCKS && <Label style={[styles.tag, { color: color.vip }]}>DEMO</Label>}
    </View>
    {children}
  </ScrollView>;
}

function Digit({ value, size }: { value: number; size: number }) {
  const still = useReducedMotion();
  const height = size + 6;
  const position = useSharedValue(still ? value : 0);
  useEffect(() => {
    position.value = still ? value : withTiming(value, { duration: 520 });
  }, [value, still]);
  const roll = useAnimatedStyle(() => ({ transform: [{ translateY: -position.value * height }] }));
  return <View style={{ overflow: 'hidden', height }}>
    <Animated.View style={roll}>
      {[0,1,2,3,4,5,6,7,8,9].map(n => <Label key={n} allowFontScaling={false}
        style={[ui.number, { height, lineHeight: height, fontSize: size, textAlign: 'center', fontFamily: fonts.heading }]}>{n}</Label>)}
    </Animated.View>
  </View>;
}

export function CreditCounter({ value, large = false }: { value: number; large?: boolean }) {
  const text = number(value);
  const size = large ? 36 : text.length > 6 ? 16 : 22;
  return <View accessible accessibilityLabel={text + ' credits'} accessibilityLiveRegion="polite">
    <View aria-hidden style={{ flexDirection: 'row', alignItems: 'center' }}>
      {text.split('').map((d, i) => d === ','
        ? <Label allowFontScaling={false} key={'comma' + i} style={{ fontSize: size, fontFamily: fonts.heading }}>,</Label>
        : <Digit key={text.length - i + 'digit'} value={Number(d)} size={size} />)}
    </View>
  </View>;
}

export function CreditsIcon({ size = 34 }) {
  return <View style={[ui.center, { width: size, height: size, borderRadius: size / 2, boxShadow: '0 0 23px #c5ff3821' }]}>
    <Coins color={color.accent} size={size} strokeWidth={2.2} />
  </View>;
}

export function LinkRow({ label, onPress }: { label: string; onPress: () => void }) {
  return <Press accessibilityLabel={label} style={[ui.row, ui.control]} onPress={onPress}>
    <Label style={{ color: color.accent, fontFamily: fonts.medium, fontSize: 14 }}>{label}</Label>
    <ChevronRight color={color.accent} size={16} />
  </Press>;
}
