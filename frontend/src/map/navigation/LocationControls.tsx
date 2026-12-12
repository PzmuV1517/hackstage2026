import { View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { Check, ChevronDown, LocateFixed, MapPin, RotateCcw } from 'lucide-react-native';
import { glass, Press } from '../../components/AnimatedTabs';
import { Label } from '../../components/UI';
import { color, fonts, ui } from '../../theme';
import { USE_MOCKS } from '../../api';
import type { Navigation } from './useMissionNavigation';

const text = { fontFamily: fonts.medium, fontSize: 11 };
export function LocationControls({ nav, expanded, compact, toggle, reset }: {
  nav: Navigation; expanded: boolean; compact: boolean; toggle: () => void; reset: () => void;
}) {
  const title = nav.demo ? 'Demo Location' : 'GPS location';
  return <View style={{ position: 'absolute', top: 68, left: 13, gap: 5, alignItems: 'flex-start', zIndex: 4 }}>
    <Press accessibilityLabel="Location options" onPress={toggle} style={[glass, ui.row,
      { height: 30, paddingHorizontal: 10, gap: 5, backgroundColor: '#0c111df5' }]}>
      <LocateFixed size={14} color="#66b6ff" />
      <Label style={text}>{title}</Label>
      <ChevronDown size={13} color={color.text} />
    </Press>
    {expanded && <Animated.View entering={ZoomIn.duration(185)}
      style={[glass, { backgroundColor: '#161822fc', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, width: 215 }]}>
      <Press accessibilityLabel="Use GPS" style={[ui.row, { height: 35 }]}
        onPress={() => { nav.changeSource(false); toggle(); }}>
        <LocateFixed size={16} color="#66b6ff" /><Label style={[text, { flex: 1 }]}>Use GPS</Label>
        {!nav.demo && <Check size={15} color={color.accent} />}
      </Press>
      {USE_MOCKS && <>
        <Press accessibilityLabel="Use Demo Location" style={[ui.row, ui.line, { height: 35 }]}
          onPress={() => { nav.changeSource(true); toggle(); }}>
          <MapPin size={16} color={color.vip} /><Label style={[text, { flex: 1 }]}>Demo Location</Label>
          {nav.demo && <Check size={15} color={color.accent} />}
        </Press>
        <Press accessibilityLabel="Reset demo position" style={[ui.row, ui.line, { height: 35 }]} onPress={reset}>
          <RotateCcw size={15} color={color.text} /><Label style={[text, { flex: 1 }]}>Reset demo position</Label>
        </Press>
        <Label style={{ color: '#b7bdcd', fontSize: 10, paddingVertical: 4 }}>Long-press a walkway to move your demo position.</Label>
      </>}
    </Animated.View>}
    {!expanded && !!nav.message && (!nav.mission || compact) &&
      <Animated.View entering={FadeIn} style={[glass, { padding: 9, maxWidth: 201 }]}>
        <Label accessibilityLiveRegion="polite" style={text}>{nav.message}</Label>
      </Animated.View>}
  </View>;
}
