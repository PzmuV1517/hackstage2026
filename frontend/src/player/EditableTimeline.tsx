import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { ArrowLeft, ArrowRight, GripVertical, Minus, Plus, Trash2 } from 'lucide-react-native';
import { spring } from '../components/AnimatedTabs';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { media, Still } from './Media';
import { length, limit, move, total, trim, type Fragment } from './montage';
import { touchStyle } from './Playback';

type Props = {
  list: Fragment[]; index: number; playing: boolean; position: number; select: (i: number) => void;
  update: (list: Fragment[], index: number, atEnd?: boolean) => void;
};

function Strip({ part, index, width, selected, drag, select, drop }: {
  part: Fragment; index: number; width: number; selected: boolean; drag: (on: boolean) => void;
  select: () => void; drop: (dx: number) => void;
}) {
  const x = useSharedValue(0);
  const zoom = useSharedValue(1);
  const active = useSharedValue(0);
  useEffect(() => { active.value = withSpring(selected ? 1 : 0, spring); }, [selected]);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scale: zoom.value }], opacity: 0.68 + active.value * 0.32,
  }));
  function release() { drag(false); x.value = 0; zoom.value = withSpring(1, spring); }
  const responder = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderGrant: () => { select(); drag(true); zoom.value = withSpring(1.05, spring); },
    onPanResponderMove: (_, g) => { x.value = g.dx; },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => { release(); drop(g.dx); },
    onPanResponderTerminate: release,
  });
  const count = Math.min(12, Math.ceil(width / 42));
  return <Animated.View {...responder.panHandlers} style={[{ width, zIndex: selected ? 2 : 1, ...touchStyle }, motion]}>
    <Button accessibilityLabel={'Segment ' + (index + 1) + ' by ' + part.source.username}
      accessibilityHint="Drag to reorder or use Move left and Move right." accessibilityState={{ selected }}
      onPress={select} style={[styles.strip, { borderColor: selected ? color.accent : color.border }]}>
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]} pointerEvents="none">
        {Array.from({ length: count }, (_, n) => <View key={n} style={{ flex: 1 }}>
          <Still source={part.source.thumb} index={part.id} />
        </View>)}
      </View>
      <View style={[ui.row, { gap: 1, padding: 3, backgroundColor: color.scrim, borderRadius: radius.sm }]} pointerEvents="none">
        <GripVertical size={14} color={color.text} />
        <Label style={{ fontSize: 11 }}>{width > 79 ? length(part).toFixed(2) + 's' : index + 1}</Label>
      </View>
    </Button>
  </Animated.View>;
}

export function EditableTimeline({ list, index, playing, position, select, update }: Props) {
  const [width, setWidth] = useState(280);
  const [dragging, drag] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const duration = total(list);
  const px = Math.max(18, width / duration, 44 / Math.min(...list.map(length)));
  const part = list[index];
  const mark = position * px;
  const step = px > 60 ? 1 : px > 26 ? 2 : 5;
  useEffect(() => {
    if (!dragging) scroll.current?.scrollTo({ x: Math.max(0, mark - width * 0.45), animated: false });
  }, [mark, width, dragging, playing]);
  function reorder(i: number, target: number) {
    if (i !== target) update(move(list, i, target), target);
  }
  function drop(i: number, dx: number) {
    const center = total(list.slice(0, i)) + length(list[i]) / 2 + dx / px;
    const target = list.findIndex((_, n) => total(list.slice(0, n + 1)) > center);
    reorder(i, target < 0 ? list.length - 1 : target);
  }
  return <View style={{ gap: space.sm }} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    <View style={ui.between}>
      <Label style={ui.heading}>Timeline</Label>
      <Label style={ui.small}>Drag to reorder</Label>
    </View>
    <ScrollView horizontal scrollEnabled={!dragging} ref={scroll} showsHorizontalScrollIndicator={false}>
      <View style={{ width: duration * px, height: 99 }}>
        <View style={{ height: 28 }}>
          {Array.from({ length: Math.ceil(duration / step) }, (_, n) => <Label key={n}
            style={[styles.tick, { left: n * step * px }]}>{n * step}s</Label>)}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {list.map((p, i) => <Strip key={p.id} index={i} part={p} width={length(p) * px} selected={index === i}
            drag={drag} select={() => select(i)} drop={dx => drop(i, dx)} />)}
        </View>
        <View pointerEvents="none" style={[styles.needle, { left: limit(mark - 1, 0, duration * px - 2) }]} />
      </View>
    </ScrollView>
    <View style={ui.between}>
      <View style={{ flex: 1 }}>
        <Label numberOfLines={1} style={{ fontFamily: fonts.medium }}>{index + 1} · @{part.source.username}</Label>
        <Label style={ui.small}>{length(part).toFixed(2)}s selected</Label>
      </View>
      <Button accessibilityLabel="Move left" disabled={index === 0} onPress={() => reorder(index, index - 1)}>
        <ArrowLeft color={index ? color.text : color.muted} size={20} /></Button>
      <Button accessibilityLabel="Move right" disabled={index === list.length - 1} onPress={() => reorder(index, index + 1)}>
        <ArrowRight color={index === list.length - 1 ? color.muted : color.text} size={20} /></Button>
      <Button accessibilityLabel="Remove segment" onPress={() => update(list.filter(p => p !== part), Math.max(0, index - 1))}>
        <Trash2 color={color.sponsor} size={19} /></Button>
    </View>
    <View style={ui.row}>
      {(['start', 'end'] as const).map(side => <View key={side} style={{ flex: 1, gap: space.xs }}>
        <Label style={ui.small}>{side === 'start' ? 'Trim start' : 'Trim end'}</Label>
        <View style={[ui.between, { backgroundColor: color.raised, gap: 0, borderRadius: radius.md }]}>
          {[-1, 1].map(dir => {
            const next = trim(list, index, side, part[side] + dir * 0.25);
            const disabled = Math.abs(next[index][side] - part[side]) < 0.00001;
            const Icon = dir < 0 ? Minus : Plus;
            return <Button key={dir} disabled={disabled} accessibilityLabel={(dir < 0 ? 'Decrease ' : 'Increase ') + side}
              onPress={() => update(next, index, side === 'end')}>
              <Icon color={disabled ? color.muted : color.accent} size={17} />
            </Button>;
          })}
          <Label pointerEvents="none" numberOfLines={1} adjustsFontSizeToFit style={[styles.time, ui.number]}>{part[side].toFixed(2)}</Label>
        </View>
      </View>)}
    </View>
    <Label style={ui.small}>Song time in seconds · 0.25s per step</Label>
  </View>;
}

const styles = StyleSheet.create({
  strip: { height: 64, overflow: 'hidden', borderRadius: radius.sm, borderWidth: 2, backgroundColor: color.bg },
  tick: { position: 'absolute', fontSize: 11, color: color.secondary, paddingLeft: 4, borderLeftWidth: 1, borderLeftColor: color.muted },
  needle: { position: 'absolute', top: 16, bottom: 1, width: 2, backgroundColor: color.accent, boxShadow: '0px 0px 6px #c5ff3888' },
  time: { position: 'absolute', left: 28, right: 28, fontSize: 12, textAlign: 'center' },
});
