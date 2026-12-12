import { useEffect } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Flag } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { styles } from './styles';

function Segment({ index, progress }: { index: number; progress: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({
    width: (100 * Math.max(0, Math.min(1, progress.value - index)) + '%') as `${number}%`,
  }));
  return <View style={{ flex: 1, backgroundColor: '#40404c', height: 7, borderRadius: 5, overflow: 'hidden' }}>
    <Animated.View style={[{ backgroundColor: color.accent, height: '100%', borderRadius: 5 }, fill]} />
  </View>;
}

export function MissionProgress({ completed, total }: { completed: number; total: number }) {
  const compact = useWindowDimensions().width < 410;
  // For a large programme, group missions so that individual segments stay legible.
  const segments = Math.min(32, total);
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(total ? completed / total * segments : 0, { duration: 600 });
  }, [completed, total, segments]);
  const count = completed + ' of ' + total + ' completed';
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Your progress" aria-valuetext={count}
    aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}
    accessibilityValue={{ min: 0, max: total, now: completed, text: count }}
    style={[styles.surface, ui.row, { marginHorizontal: 2, paddingHorizontal: compact ? 13 : 18,
      paddingVertical: compact ? 8 : 12, gap: compact ? 12 : 15 }]}>
    <View style={[ui.center, { width: 48, height: 48, backgroundColor: '#26262a', borderRadius: 14,
      borderWidth: 1, borderColor: '#34343b' }]}>
      <Flag size={24} color={color.accent} />
    </View>
    <View style={styles.divider} />
    <View style={{ flex: 1 }}>
      <Label style={{ fontFamily: fonts.heading, fontSize: 16, letterSpacing: -0.4, lineHeight: 20 }}>Your progress</Label>
      <Label style={[styles.body, { marginTop: 1 }]}>{count}</Label>
      <View style={{ flexDirection: 'row', gap: total > 12 ? 2 : 5, marginTop: 9, marginBottom: 5 }}>
        {Array.from({ length: segments }, (_, index) => <Segment key={index} index={index} progress={progress} />)}
      </View>
    </View>
  </View>;
}
