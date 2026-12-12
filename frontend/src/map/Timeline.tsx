import { View, useWindowDimensions, StyleSheet } from 'react-native';
import { AudioLines, ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { ActivityBucket } from '../../../contract/types';
import { Button, Label } from '../components/UI';
import { breakpoint, color, fonts, icon, radius, space, ui } from '../theme';
import { clock, date, zone } from '../utils/time';

type Props = { items: ActivityBucket[]; index: number; select: (i: number) => void };

export function Timeline({ items, index, select }: Props) {
  const { width } = useWindowDimensions();
  const wide = width >= breakpoint.tablet;
  const item = items[index];
  if (!item) return <Label style={[ui.small, { padding: space.lg }]}>No activity for this period.</Label>;
  const max = Math.max(1, ...items.map(b => b.count));
  return <View style={[ui.line, { backgroundColor: color.surface }]}>
    <View style={styles.wrap}>
      <View style={ui.between}>
        <View style={ui.row}>
          <AudioLines color={color.accent} size={icon.md} />
          <Label style={{ fontFamily: fonts.medium }}>{wide ? 'Festival activity' : 'Activity'}</Label>
          {wide && <Label style={ui.small}>{date(item.at)} · {zone(item.at)}</Label>}
        </View>
        <View style={ui.row}>
          <Label style={[ui.small, ui.number]}>{item.count} {item.count === 1 ? 'video' : 'videos'}</Label>
          <Button accessibilityLabel="Previous minute" disabled={!index} onPress={() => select(index - 1)}>
            <ChevronLeft size={icon.md} color={index ? color.text : color.muted} />
          </Button>
          <Label accessibilityLiveRegion="polite" style={[ui.heading, ui.number, { color: color.accent }]}>{clock(item.at)}</Label>
          <Button accessibilityLabel="Next minute" disabled={index === items.length - 1} onPress={() => select(index + 1)}>
            <ChevronRight size={icon.md} color={index === items.length - 1 ? color.muted : color.text} />
          </Button>
        </View>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {items.map((b, i) => <Button key={b.at} accessibilityLabel={`${clock(b.at)}, ${b.count} ${b.count === 1 ? 'video' : 'videos'}`}
          accessibilityState={{ selected: i === index }} onPress={() => select(i)}
          style={{ flex: 1, height: wide ? 60 : 48, minWidth: 0, justifyContent: 'flex-end' }}>
          <View style={{ width: '73%', maxWidth: 26, borderRadius: radius.sm / 2,
            backgroundColor: i <= index ? color.accent : color.chart,
            height: Math.max(3, (wide ? 48 : 36) * b.count / max) }} />
          {i === index && <View style={styles.cursor}><View style={styles.dot} /></View>}
        </Button>)}
      </View>
      <View style={[ui.between, { marginTop: space.sm }]}>
        {items.map((b, i) => (i % (wide ? 5 : 10) === 0 || i === items.length - 1) &&
          <Label key={b.at} style={[ui.small, ui.number]}>{clock(b.at)}</Label>)}
      </View>
      {!wide && <Label style={[ui.small, { marginTop: space.sm }]}>{date(item.at)} · {zone(item.at)}</Label>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'center', width: '100%', maxWidth: 1100, paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.md },
  cursor: { position: 'absolute', top: 4, bottom: -3, width: 2, alignItems: 'center', backgroundColor: color.text },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: color.text, top: -3 },
});
