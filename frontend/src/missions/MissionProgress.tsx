import { useEffect } from 'react';
import { View } from 'react-native';
import { Flag } from 'lucide-react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';

export function MissionProgress({ completed, total }: { completed: number; total: number }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(total ? completed / total : 0, { duration: 600 });
  }, [completed, total]);
  const fill = useAnimatedStyle(() => ({ width: (100 * progress.value + '%') as `${number}%` }));
  const count = completed + ' of ' + total + ' completed';
  if (!total) return null;
  return <View accessible accessibilityRole="progressbar" accessibilityLabel="Your progress"
    accessibilityValue={{ min: 0, max: total, now: completed, text: count }} style={[ui.row, { paddingHorizontal: 3 }]}>
    <Flag size={14} color={color.accent} />
    <Label style={{ fontFamily: fonts.medium, fontSize: 12 }}>{count}</Label>
    <View style={{ flex: 1, backgroundColor: '#36353b', height: 6, borderRadius: 4, overflow: 'hidden' }}>
      <Animated.View style={[{ backgroundColor: color.accent, height: 6, borderRadius: 4 }, fill]} />
    </View>
  </View>;
}
