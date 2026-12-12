import { useEffect, useRef, useState, type ReactNode, type ComponentRef } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { ArrowUpFromLine, Clock3, MapPin, Plus, Upload } from 'lucide-react-native';
import { spring } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { media, Pill, Rise, Still } from './Media';

function Frame({ side, open }: { side: number; open: boolean }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => { if (!reduced) t.value = withSpring(open ? 1.17 : 1, spring); }, [open, reduced]);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: side * 72 * t.value }, { translateY: side ? 10 : -10 * t.value },
      { rotate: (side * 13 * t.value) + 'deg' }, { scale: (side ? 0.91 : 1) * (0.85 + t.value * 0.15) }],
  }));
  return <Animated.View style={[styles.frame, motion]}>
    <Still index={side === 0 ? 0 : side === 1 ? 2 : 1} />
  </Animated.View>;
}

export function DropZone({ children, drop }: { children: ReactNode; drop?: (file: File) => void }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!drop || Platform.OS !== 'web' || !ref.current) return;
    const node = ref.current as unknown as HTMLElement;
    function over(e: DragEvent) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setActive(true);
    }
    function leave(e: DragEvent) {
      if (!node.contains(e.relatedTarget as Node | null)) setActive(false);
    }
    function receive(e: DragEvent) {
      e.preventDefault();
      setActive(false);
      const file = e.dataTransfer?.files[0];
      if (file) drop?.(file);
    }
    node.addEventListener('dragover', over);
    node.addEventListener('dragleave', leave);
    node.addEventListener('drop', receive);
    return () => {
      node.removeEventListener('dragover', over);
      node.removeEventListener('dragleave', leave);
      node.removeEventListener('drop', receive);
    };
  }, [drop]);
  return <View ref={ref} style={{ gap: space.lg }}>
    {children}
    {active && <View pointerEvents="none" style={[StyleSheet.absoluteFill, ui.center, styles.drag]}>
      <Plus size={32} color={color.accent} /><Label style={ui.heading}>Drop your video</Label>
    </View>}
  </View>;
}

export function UploadHero({ choose }: { choose: () => void }) {
  const wide = useWindowDimensions().width >= 720;
  const [hover, setHover] = useState(false);
  return <Rise>
    <View style={[ui.panel, styles.hero, wide && { paddingVertical: 36, gap: space.xl }]}>
      <View style={[ui.center, { height: wide ? 226 : 195, width: '100%' }]}
        onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        <View style={styles.halo} />
        <View style={[ui.center, { transform: [{ scale: wide ? 1.18 : 1 }] }]}>
          {[-1, 1, 0].map(side => <Frame key={side} side={side} open={hover} />)}
        </View>
        <View style={[media.glow, media.round, styles.upload]}><Upload color={color.bg} size={24} strokeWidth={2.5} /></View>
      </View>
      <View style={[ui.center, { gap: space.sm }]}>
        <Label style={[ui.title, { fontSize: wide ? 38 : 30 }]}>Add your angle<Label style={[ui.title, { color: color.accent }]}>.</Label></Label>
        <Label style={[media.sub, { textAlign: 'center', maxWidth: 298 }]}>One festival. Thousands of perspectives. Share the moment you captured.</Label>
      </View>
      <View style={{ width: '100%', maxWidth: 356, gap: space.sm }}>
        <Pill label="Choose a video" icon={ArrowUpFromLine} onPress={choose} />
        {wide && Platform.OS === 'web' && <Label style={[ui.small, { textAlign: 'center' }]}>or drop a video here</Label>}
      </View>
    </View>
    <View style={[ui.row, { alignItems: 'stretch', gap: space.md }]}>
      {[{ Icon: MapPin, title: 'Your location', detail: 'Keep the original GPS data.' },
        { Icon: Clock3, title: 'Perfect timing', detail: 'Keep the capture time.' }].map(({ Icon, title, detail }) =>
        <View key={title} style={[media.dark, { flex: 1, gap: space.xs, padding: wide ? space.xl : space.md }]}>
          <Icon color={color.accent} size={21} style={{ marginBottom: 6 }} />
          <Label style={{ fontFamily: fonts.medium }}>{title}</Label>
          <Label style={[ui.small, { lineHeight: 18 }]}>{detail}</Label>
        </View>)}
    </View>
    <Label style={[ui.small, { textAlign: 'center' }]}>Every angle makes the festival replay better.</Label>
  </Rise>;
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.lg, overflow: 'hidden', gap: space.lg },
  frame: { position: 'absolute', width: 116, height: 159, borderWidth: 2, borderColor: '#ffffff40',
    borderRadius: radius.md, backgroundColor: color.bg, overflow: 'hidden', boxShadow: '0px 10px 24px #000000aa' },
  halo: { position: 'absolute', width: 175, height: 102, borderRadius: 90, backgroundColor: '#c5ff381f',
    boxShadow: '0px 0px 72px 20px #c5ff381f' },
  upload: { position: 'absolute', bottom: 1, width: 54, height: 54, borderWidth: 4, borderColor: color.surface },
  drag: { backgroundColor: '#101216f5', borderWidth: 2, borderRadius: radius.lg, borderColor: color.accent, gap: space.md },
});
