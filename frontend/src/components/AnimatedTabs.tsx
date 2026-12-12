import { useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { selectionAsync } from 'expo-haptics';
import type { LucideIcon } from 'lucide-react-native';
import { color, fonts, ui } from '../theme';

export const spring = { stiffness: 380, damping: 30, mass: 0.9 };
export const glass = { backgroundColor: color.glass, borderRadius: 20, borderWidth: 1, borderColor: color.rim } as const;

export function tick() {
  if (Platform.OS === 'ios' || Platform.OS === 'android') void selectionAsync().catch(() => {});
}

const AnimatedPress = Animated.createAnimatedComponent(Pressable);
type ButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode; style?: StyleProp<ViewStyle>; pressedScale?: number;
};

export function Press({ children, style, pressedScale = 0.96, ...props }: ButtonProps) {
  const size = useSharedValue(1);
  const feedback = useAnimatedStyle(() => ({ transform: [{ scale: size.value }] }));
  return <AnimatedPress accessibilityRole="button" hitSlop={3} {...props}
    onPressIn={() => { size.value = withTiming(pressedScale, { duration: 80 }); }}
    onPressOut={() => { size.value = withSpring(1, spring); }}
    style={[ui.center, style, feedback]}>{children}</AnimatedPress>;
}

type Tab = { label: string; Icon?: LucideIcon; disabled?: boolean };
type Mode = 'filters' | 'nav' | 'details' | 'missions';

function Item({ tab: { label, Icon, disabled }, selected, mode, action }: {
  tab: Tab; selected: boolean; mode: Mode; action: () => void;
}) {
  const nav = mode === 'nav';
  const upload = nav && label === 'Upload';
  const progress = useSharedValue(Number(selected));
  useEffect(() => { progress.value = withTiming(Number(selected), { duration: 190 }); }, [selected]);
  const active = nav ? color.accent : color.bg;
  const text = useAnimatedStyle(() => ({ color: interpolateColor(progress.value, [0, 1], [color.text, active]) }));
  const zoom = useAnimatedStyle(() => ({ transform: [{ scale: 1 + progress.value * 0.06 }] }));
  const front = useAnimatedStyle(() => ({ opacity: progress.value }));
  const back = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const size = nav ? 22 : 15;
  return <Press accessibilityLabel={label} accessibilityRole="tab" aria-selected={selected} accessibilityState={{ selected, disabled }}
    disabled={disabled} onPress={action} style={{ flex: 1, flexDirection: nav ? 'column' : 'row',
      opacity: disabled ? 0.4 : 1, gap: nav ? 3 : 6, height: '100%' }}>
    {Icon && (upload ?
      <View style={[ui.center, { width: 34, height: 34, borderRadius: 17, backgroundColor: color.accent,
        boxShadow: '0px 0px 16px #c5ff3838', marginTop: -7 }]}>
        <Icon size={23} color={color.bg} />
      </View> :
      <Animated.View style={zoom}>
        <Animated.View style={back}><Icon size={size} color={color.text} strokeWidth={1.8} /></Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, front]}><Icon size={size} color={active} /></Animated.View>
      </Animated.View>)}
    <Animated.Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.25}
      style={[{ fontSize: mode === 'missions' ? 14 : mode === 'details' ? 10 : 11, letterSpacing: -0.25,
        fontFamily: mode === 'filters' || mode === 'missions' || selected ? fonts.medium : fonts.body }, text]}>{label}</Animated.Text>
  </Press>;
}

// The continuous and fluid variants share a moving, measured indicator.
export function AnimatedTabs({ tabs, mode, index, select }: {
  tabs: Tab[]; mode: Mode; index: number; select: (next: number) => void;
}) {
  const nav = mode === 'nav';
  const position = useSharedValue(index);
  const width = useSharedValue(0);
  useEffect(() => {
    position.value = withSpring(index, nav ? { stiffness: 280, damping: 25, mass: 0.8 } : spring);
  }, [index, nav]);
  const count = tabs.length;
  const indicator = useAnimatedStyle(() => ({
    width: width.value / count, transform: [{ translateX: width.value / count * position.value }],
  }));
  return <View style={[!nav && glass, { padding: nav ? 0 : 3, height: nav ? 58 : mode === 'details' ? 32 : 38 },
    !nav && { backgroundColor: '#22232dee', boxShadow: 'inset 0px 1px 9px #ffffff0f, 0px 3px 14px #00000036' },
    mode === 'missions' && { height: 46, paddingVertical: 0, borderRadius: 24, backgroundColor: '#111116', borderColor: '#3d3d47', boxShadow: 'none' }]}>
    <View onLayout={e => { width.value = e.nativeEvent.layout.width; }} style={{ flex: 1, flexDirection: 'row' }}>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, paddingHorizontal: nav ? 9 : 0 },
        mode === 'missions' && { paddingVertical: 4 }, indicator]}>
        <View style={[{ flex: 1, borderRadius: 20 }, nav ?
          { borderRadius: 14, backgroundColor: '#c5ff380c', borderBottomWidth: 1, borderBottomColor: '#c5ff3860',
            boxShadow: 'inset 0 -7px 12px #c5ff3814' } :
          { backgroundColor: mode === 'details' ? color.silver : color.accent,
            boxShadow: mode === 'missions' ? 'none' : mode === 'details' ? '0 1px 8px #ffffff26' : '0 0 18px #c5ff384a' }]} />
      </Animated.View>
      {tabs.map((tab, i) => <Item key={i} tab={tab} selected={i === index} mode={mode}
        action={() => { if (index !== i) tick(); select(i); }} />)}
    </View>
  </View>;
}
