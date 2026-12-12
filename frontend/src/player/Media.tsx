import { useEffect, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { ArrowRight, type LucideIcon } from 'lucide-react-native';
import { Press, spring } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';

// Poster frames from the two original recordings in vision/videos.
export const posters = [require('./assets/stage.jpg'), require('./assets/beams.jpg'), require('./assets/spotlight.jpg')];
export const timestamp = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

export function Still({ source, index = 0 }: { source?: string | null; index?: number }) {
  const [failed, setFailed] = useState('');
  const image: ImageSourcePropType = source && failed !== source ? { uri: source } : posters[index % posters.length];
  return <Image source={image} resizeMode="cover" onError={() => setFailed(source ?? '')}
    style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />;
}

export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const still = useReducedMotion();
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => { if (!still) t.value = withDelay(delay, withSpring(1, spring)); }, [delay, still]);
  const style = useAnimatedStyle(() => ({ opacity: t.value, transform: [{ translateY: (1 - t.value) * 14 }] }));
  return <Animated.View style={[{ gap: space.lg }, style]}>{children}</Animated.View>;
}

export function Pill({ label, onPress, icon: Icon = ArrowRight, disabled, secondary }: {
  label: string; onPress: () => void; icon?: LucideIcon; disabled?: boolean; secondary?: boolean;
}) {
  const tint = secondary ? color.text : color.bg;
  return <Press accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={[ui.row, { backgroundColor: secondary ? color.raised : color.accent, opacity: disabled ? 0.48 : 1,
      paddingHorizontal: space.lg, minHeight: 52, borderRadius: radius.pill }]}>
    <Icon color={tint} size={20} strokeWidth={2.3} />
    <Label style={{ color: tint, fontFamily: fonts.medium, fontSize: 16, flexShrink: 1 }}>{label}</Label>
  </Press>;
}

export function Progress({ label }: { label: string }) {
  const still = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (!still) progress.value = withRepeat(withTiming(1, { duration: 1050 }), -1, true);
    return () => cancelAnimation(progress);
  }, [still]);
  const motion = useAnimatedStyle(() => ({ left: (progress.value * 65 + '%') as `${number}%` }));
  return <View style={{ gap: space.md }} accessibilityRole="progressbar" accessibilityLabel={label}>
    <Label accessibilityLiveRegion="polite" style={{ fontFamily: fonts.medium }}>{label}</Label>
    <View style={{ height: 5, borderRadius: 4, backgroundColor: color.border }}>
      <Animated.View style={[{ height: 5, borderRadius: 4, width: '35%', backgroundColor: color.accent }, motion]} />
    </View>
  </View>;
}

export const media = StyleSheet.create({
  badge: { borderRadius: radius.pill, backgroundColor: '#0b0b0bc9', paddingVertical: 6, paddingHorizontal: 10 },
  eyebrow: { fontFamily: fonts.medium, fontSize: 11, letterSpacing: 1.4, color: color.accent },
  glow: { boxShadow: '0px 4px 24px #c5ff3838', backgroundColor: color.accent },
  round: { minWidth: 48, minHeight: 48, borderRadius: radius.pill, justifyContent: 'center', alignItems: 'center' },
  sub: { fontSize: 14, lineHeight: 20, color: color.secondary },
  dark: { ...ui.panel, padding: space.lg, gap: space.md },
  deck: { backgroundColor: color.raised, borderWidth: 1, borderColor: color.rim, overflow: 'hidden', borderRadius: radius.lg },
});
