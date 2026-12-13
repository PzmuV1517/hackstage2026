import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { ArrowUpFromLine, AudioLines } from 'lucide-react-native';
import type { Profile } from '../../../contract/types';
import { Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { media, Pill, Rise } from './Media';

function Cover() {
  const still = useReducedMotion();
  const drift = useSharedValue(0);
  useEffect(() => {
    if (!still) drift.value = withRepeat(withTiming(14, { duration: 6400 }), -1, true);
    return () => cancelAnimation(drift);
  }, [still]);
  const flow = useAnimatedStyle(() => ({ transform: [{ translateX: drift.value }] }));
  return <View style={styles.cover}>
    <Animated.View pointerEvents="none" style={[styles.pattern, flow]}>
      <Svg height="100%" width="100%" viewBox="0 0 400 124" preserveAspectRatio="none">
        {Array.from({ length: 19 }, (_, i) =>
          <Path key={i} d={`M-12 ${102 + i * 5} Q80 ${26 + i * 6} 174 ${88 + i * 3} C285 ${145 - i * 5} 252 ${-86 + i * 12} 426 ${24 + i * 6}`}
            stroke={color.accent} strokeOpacity={0.17 + i * 0.029} strokeWidth={0.9} fill="none" />)}
        <Circle cx={323} cy={38} r={29} stroke={color.accent} strokeOpacity={0.25} fill="none" />
        <Circle cx={323} cy={38} r={3.5} fill={color.accent} />
      </Svg>
    </Animated.View>
    <Label style={[media.eyebrow, { color: color.text, fontSize: 10 }]}>YOUR FESTIVAL. YOUR STORY.</Label>
  </View>;
}

function Counter({ value }: { value?: number }) {
  const still = useReducedMotion();
  const [shown, set] = useState(0);
  useEffect(() => {
    if (still || !value) return;
    let frame: number;
    let start: number | undefined;
    function tick(now: number) {
      start ??= now;
      const progress = Math.min(1, (now - start) / 420);
      set(Math.round(value! * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [still, value]);
  return <Label style={[ui.heading, ui.number, { fontSize: 23 }]}>{value == null ? '—' : still || value === 0 ? value : shown}</Label>;
}

export function ProfileCard({ user, counts }: { user: Profile; counts?: number[] }) {
  const [failed, setFailed] = useState('');
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  return <Rise>
    <View style={[media.deck, { backgroundColor: color.surface, borderColor: color.border }]}>
      <Cover />
      <View style={styles.body}>
        <View style={[ui.row, { alignItems: 'flex-start', gap: space.md }]}>
          {user.avatarUrl && failed !== user.avatarUrl ?
            <Image style={styles.avatar} source={{ uri: user.avatarUrl }} onError={() => setFailed(user.avatarUrl ?? '')} /> :
            <View style={[styles.avatar, ui.center]}><Label style={[ui.title, { color: color.bg }]}>{initials}</Label></View>}
          <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
            <Label style={[ui.heading, { fontSize: 23 }]} numberOfLines={2}>{user.name}</Label>
            <Label style={media.sub} numberOfLines={1}>@{user.username}</Label>
          </View>
        </View>
        {!!counts?.[2] && <View style={[ui.row, styles.creator]}>
          <AudioLines size={15} color={color.accent} />
          <Label style={{ color: color.accent, fontSize: 12, fontFamily: fonts.medium }}>Festival Creator</Label>
        </View>}
        <View style={[ui.line, ui.row, { paddingTop: space.md, gap: 0 }]}>
          {['Uploads', 'Stitches', 'Festivals'].map((name, i) =>
            <View key={name} accessible accessibilityLabel={name + ' ' + (counts?.[i] ?? 'unavailable')}
              style={[ui.center, { flex: 1, gap: 2 }, i > 0 && styles.divider]}>
              <Counter value={counts?.[i]} /><Label style={ui.small}>{name}</Label>
            </View>)}
        </View>
        <Pill label="Upload video" icon={ArrowUpFromLine} onPress={() => router.navigate('/upload')} />
      </View>
    </View>
  </Rise>;
}

const styles = StyleSheet.create({
  cover: { height: 118, backgroundColor: '#171c10', overflow: 'hidden', padding: space.lg },
  pattern: { position: 'absolute', top: 0, bottom: 0, left: -20, right: -5 },
  body: { padding: space.lg, gap: space.lg },
  avatar: { width: 88, height: 88, marginTop: -49, backgroundColor: color.accent, borderWidth: 5, borderColor: color.surface, borderRadius: radius.pill },
  creator: { backgroundColor: '#c5ff3810', alignSelf: 'flex-start', paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill },
  divider: { borderLeftWidth: 1, borderLeftColor: color.border },
});
