import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { router } from 'expo-router';
import { CalendarClock, CheckCircle2, Upload, X } from 'lucide-react-native';
import { USE_MOCKS } from '../api';
import { Press, spring } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { clock, date, zone } from '../utils/time';
import { Destination, MissionCover, MissionDirectionsButton } from './MissionCards';
import { styles } from './styles';
import type { MissionItem } from './useMissions';

export type Selection = { id: string; y: number; height: number };

export function MissionDetails({ item, origin, close }: {
  item: MissionItem; origin: Selection; close: () => void;
}) {
  const { mission, status } = item;
  const { startsAt, endsAt } = mission;
  const panel = useRef<React.ComponentRef<typeof View>>(null);
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);
  const offset = useSharedValue(0);
  const scale = useSharedValue(1);
  const measured = useRef(false);

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.value * 0.82 }));
  const expansion = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value * (1 - progress.value) + drag.value },
      { scale: 1 - (1 - scale.value) * (1 - progress.value) }],
    opacity: Math.min(1, progress.value * 3),
  }));
  function expand() {
    if (measured.current) return;
    panel.current?.measureInWindow((_, y, __, height) => {
      if (height <= 0) return;
      measured.current = true;
      offset.value = origin.y + origin.height / 2 - y - height / 2;
      scale.value = Math.max(0.55, Math.min(0.96, origin.height / height));
      progress.value = withSpring(1, spring);
    });
  }
  const dismiss = useCallback(() => {
    progress.value = withTiming(0, { duration: 185 }, finished => {
      if (finished) scheduleOnRN(close);
    });
  }, [close, progress]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { dismiss(); return true; });
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss(); };
    if (typeof document !== 'undefined') document.addEventListener('keydown', escape);
    return () => {
      listener.remove();
      if (typeof document !== 'undefined') document.removeEventListener('keydown', escape);
    };
  }, [dismiss]);
  const swipe = Gesture.Pan().activeOffsetY(8)
    .onUpdate(e => { drag.value = Math.max(0, e.translationY); })
    .onEnd(e => {
      if (drag.value > 75 || e.velocityY > 850) scheduleOnRN(dismiss);
      drag.value = withSpring(0, spring);
    });

  return <View style={[StyleSheet.absoluteFill, ui.center, { padding: 12, zIndex: 9 }]}
    accessibilityViewIsModal onAccessibilityEscape={dismiss}>
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#040407' }, backdrop]}>
      <Pressable style={ui.fill} onPress={dismiss} accessible={false} />
    </Animated.View>
    <Animated.View ref={panel} onLayout={expand} style={[styles.surface, { width: '100%', maxWidth: 520, maxHeight: '100%' }, expansion]}>
      <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
        <GestureDetector gesture={swipe}>
          <View collapsable={false}><MissionCover item={item} expanded /></View>
        </GestureDetector>
        <View style={{ padding: 16, gap: 12 }}>
          <Label accessibilityRole="header" style={[styles.title, { fontSize: 24, lineHeight: 27 }]}>{mission.title.replaceAll('-', '‑')}</Label>
          <Destination item={item} />
          <Label style={[styles.body, { fontSize: 14, lineHeight: 20 }]}>{item.description}</Label>
          <View style={{ borderTopWidth: 1, borderColor: color.rim, paddingTop: 12, gap: 6 }}>
            <View style={ui.row}>
              <CalendarClock color={color.vip} size={17} />
              <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>{USE_MOCKS ? 'Demo recording window' : 'Recording window'}</Label>
            </View>
            <Label style={styles.body}>{date(startsAt)} {startsAt.slice(0, 4)} · {clock(startsAt)} – {startsAt.slice(0, 10) !== endsAt.slice(0, 10) && date(endsAt) + ' '}{clock(endsAt)} · {zone(startsAt)}</Label>
          </View>
          <View style={{ gap: 5 }}>
            <Label style={{ fontFamily: fonts.medium, fontSize: 14 }}>Mission requirements</Label>
            <Label style={styles.body}>Upload an original video recorded in the mission area during this window. Keep its location and capture time intact for validation.</Label>
          </View>
          {mission.completed && <View style={ui.row}>
            <CheckCircle2 size={19} color={color.accent} />
            <Label style={{ color: color.accent, fontFamily: fonts.medium }}>Mission completed</Label>
          </View>}
          {status === 'Available' && <>
            <MissionDirectionsButton item={item} close={close} />
            <Press style={[ui.control, ui.row, { borderWidth: 1, borderColor: '#52525e', backgroundColor: '#25252e' }]}
              onPress={() => { close(); router.navigate({ pathname: '/upload', params: { missionId: mission.id } }); }}>
              <Upload size={17} color={color.text} />
              <Label style={styles.action}>Upload video</Label>
            </Press>
            {USE_MOCKS && <Label style={[styles.body, { textAlign: 'center', fontSize: 12 }]}>Demo uploads are previews only. Progress stays unchanged.</Label>}
          </>}
        </View>
      </ScrollView>
      <Press accessibilityLabel="Close mission details" onPress={dismiss}
        style={[ui.control, { backgroundColor: '#101017ed', borderWidth: 1, borderColor: color.rim, position: 'absolute', top: 9, right: 9 }]}>
        <X size={21} color={color.text} />
      </Press>
    </Animated.View>
  </View>;
}
