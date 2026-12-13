import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ChevronLeft, ChevronRight, Video } from 'lucide-react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { clamp, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { USE_MOCKS } from '../api';
import { glass, Press } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import { clock, date, zone } from '../utils/time';
import type { MapData } from './useMapData';

function Histogram({ buckets, selected, select }: MapData) {
  const [width, setWidth] = useState(1);
  const pos = useSharedValue(selected);
  const dragging = useSharedValue(false);
  const n = buckets.length;
  const peak = Math.max(1, ...buckets.map(b => b.count));
  useEffect(() => { if (!dragging.value) pos.value = withTiming(selected, { duration: 155 }); }, [selected]);
  function scrub(x: number) {
    'worklet';
    const index = clamp(Math.floor(x / width * n), 0, n - 1);
    if (index !== pos.value) {
      pos.value = index;
      scheduleOnRN(select, index);
    }
  }
  const pan = Gesture.Pan().minDistance(2).onStart(() => { dragging.value = true; })
    .onUpdate(e => { scrub(e.x); }).onFinalize(() => { dragging.value = false; });
  const tap = Gesture.Tap().onEnd((e, ok) => { if (ok) scrub(e.x); });
  const indicator = useAnimatedStyle(() => ({ transform: [{ translateX: (pos.value + 0.5) * width / n }] }));
  return <GestureDetector gesture={Gesture.Race(pan, tap)}>
    <View collapsable={false} accessible accessibilityRole="adjustable" accessibilityLabel="Recording timeline"
      accessibilityValue={{ min: 0, max: n - 1, now: selected, text: clock(buckets[selected]?.at ?? '') }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => select(clamp(selected + (e.nativeEvent.actionName === 'increment' ? 1 : -1), 0, n - 1))}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ height: 50, flexDirection: 'row', alignItems: 'flex-end', gap: Math.min(4, width / n / 3), paddingVertical: 6 }}>
      {buckets.map(({ at, count }, i) => <View key={at} pointerEvents="none" style={{ flex: 1, height: 3 + count / peak * 33,
        borderRadius: 3, backgroundColor: i === selected ? color.accent : i < selected ? '#c29cda' : '#595569' }} />)}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 3, bottom: 1, left: -1,
        width: 2, backgroundColor: color.accent, alignItems: 'center' }, indicator]}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent }} />
      </Animated.View>
    </View>
  </GestureDetector>;
}

export function Timeline({ data, compact, expanded }: { data: MapData; compact: boolean; expanded: boolean }) {
  const { buckets, selected, select, at, days, day, changeDay, bucketS } = data;
  return <View style={{ gap: 7 }}>
    <View style={ui.between}>
      <View>
        <Label style={[ui.heading, { fontSize: 17 }]}>Festival replay</Label>
        <View style={[ui.row, { gap: 4 }]}>
          <Video size={12} color={color.vip} />
          <Label style={[ui.number, { fontSize: 11, color: color.silver }]}>
            {data.inWindow ? (data.videos.length ? data.videos.length + ' recordings · 5 min' : 'No recordings · 5 min')
              : data.error ? 'Recordings unavailable' : USE_MOCKS ? 'No sample for this time' : 'Loading recordings…'}
          </Label>
        </View>
      </View>
      <View style={[glass, ui.row, { paddingHorizontal: 2 }]}>
        <Press accessibilityLabel="Previous time" disabled={!selected} onPress={() => select(selected - 1)}
          style={{ height: 34, width: 32 }}><ChevronLeft size={17} color={selected ? color.text : color.chart} /></Press>
        <Label style={[ui.number, { fontFamily: fonts.medium, fontSize: 16 }]}>{clock(at)}</Label>
        <Press accessibilityLabel="Next time" disabled={selected >= buckets.length - 1} onPress={() => select(selected + 1)}
          style={{ height: 34, width: 32 }}><ChevronRight size={17} color={selected < buckets.length - 1 ? color.text : color.chart} /></Press>
      </View>
    </View>
    {!compact && <>
      <View style={[ui.row, { gap: 5 }]}>
        {days.map((start, i) => <Press key={start} disabled={i === day} accessibilityState={{ selected: i === day }}
          onPress={() => changeDay(i)} style={[glass, { backgroundColor: i === day ? color.silver : color.glass,
            height: 25, paddingHorizontal: 8 }]}>
          <Label style={{ color: i === day ? color.bg : color.text, fontSize: 11, fontFamily: fonts.medium }}>{date(days.length === 1 ? at : start)}</Label>
        </Press>)}
        {days.length === 1 && <Label style={{ color: color.secondary, fontSize: 11 }}>{zone(at)}</Label>}
      </View>
      {buckets.length > 0 && <>
        <Histogram {...data} />
        <View style={ui.between}>
          {[0, Math.floor(buckets.length / 2), buckets.length - 1].map((i, k) =>
            <Label key={k} style={[ui.number, { fontSize: 10, color: color.secondary }]}>{clock(buckets[i].at)}</Label>)}
        </View>
      </>}
      {expanded && <Label style={[ui.small, { lineHeight: 19, marginVertical: 8 }]}>
        {USE_MOCKS ? 'Only 10 July 2025 is available. The histogram counts accepted recordings per minute. Map pins use a single five-minute example centered at 22:06. Positions are illustrative.' :
          'Each bar counts accepted recordings over ' + bucketS / 60 + ' min. The map uses a five-minute window around the selected time.'}
      </Label>}
    </>}
  </View>;
}
