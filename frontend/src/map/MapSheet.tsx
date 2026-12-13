import { useEffect, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, clamp, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { X } from 'lucide-react-native';
import { Press, spring, tick } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color } from '../theme';

export function MapSheet({ stops, snap, change, close, caption, children }: {
  stops: number[]; snap: number; change: (index: number) => void; close?: () => void; caption: ReactNode; children: ReactNode;
}) {
  const position = useSharedValue(stops[snap]);
  const start = useSharedValue(0);
  const moved = useSharedValue(false);
  const target = stops[snap];
  useEffect(() => { position.value = withSpring(target, spring); }, [target]);
  const style = useAnimatedStyle(() => ({ height: position.value }));
  function release(index: number) {
    if (index !== snap) tick();
    change(index);
  }
  const drag = Gesture.Pan().minDistance(3).onBegin(() => { moved.value = false; }).onStart(() => {
    moved.value = true;
    cancelAnimation(position);
    start.value = position.value;
  }).onUpdate(e => {
    position.value = clamp(start.value - e.translationY, stops[0], stops[2]);
  }).onEnd(e => {
    const projected = position.value - clamp(e.velocityY * 0.09, -55, 55);
    const index = projected < (stops[0] + stops[1]) / 2 ? 0 : projected > (stops[1] + stops[2]) / 2 ? 2 : 1;
    position.value = withSpring(stops[index], spring);
    scheduleOnRN(release, index);
  });
  return <Animated.View style={[{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 5,
    borderTopLeftRadius: 25, borderTopRightRadius: 25, borderTopWidth: 1, borderColor: color.rim,
    overflow: 'hidden', backgroundColor: '#12131afc', boxShadow: '0 -6px 26px #05061366, inset 0 16px 30px #7896fc0c' }, style]}>
    <GestureDetector gesture={drag}>
      <View collapsable={false} style={{ height: 39, width: '100%', alignItems: 'center' }}>
        <Press accessibilityLabel={snap === 2 ? 'Collapse sheet' : 'Expand sheet'}
          onPress={() => { if (!moved.value) release((snap + 1) % 3); }}
          style={{ width: '80%', height: 38, gap: 5 }}>
          <View style={{ height: 4, width: 36, borderRadius: 5, backgroundColor: '#babac0' }} />
          {typeof caption === 'string' ? <Label style={{ fontSize: 10, color: '#cdc6d9' }}>{caption}</Label> : caption}
        </Press>
      </View>
    </GestureDetector>
    {close && <Press accessibilityLabel="Close details" onPress={close}
      style={{ position: 'absolute', right: 12, top: 6, height: 27, width: 27, borderRadius: 10, backgroundColor: color.rim }}>
      <X size={15} color={color.text} />
    </Press>}
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flex: 1 }}
      contentContainerStyle={{ width: '100%', alignSelf: 'center', maxWidth: 690, paddingHorizontal: 15, paddingBottom: 14, gap: 12 }}>
      {children}
    </ScrollView>
  </Animated.View>;
}
