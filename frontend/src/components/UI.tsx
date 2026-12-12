import { createContext, useContext } from 'react';
import { ActivityIndicator, Pressable, Text, View, type TextProps, type PressableProps } from 'react-native';
import { AudioLines } from 'lucide-react-native';
import { color, fonts, space, ui } from '../theme';

export const CustomFonts = createContext(true);

export function Label({ style, ...props }: TextProps) {
  const loaded = useContext(CustomFonts);
  return <Text {...props} style={[{ color: color.text, fontSize: 15, fontFamily: fonts.body },
    style, !loaded && { fontFamily: undefined }]} />;
}

export function Wordmark({ compact = false, textOnly = false }) {
  return <View style={[ui.row, { gap: 5 }]} accessibilityLabel="Crowdly. One moment. Every angle.">
    {!textOnly && <AudioLines size={compact ? 23 : 30} strokeWidth={3} color={color.accent} />}
    <Label style={[ui.title, { fontSize: compact ? 24 : 32, letterSpacing: -1.8 }]}>crowdly<Label style={{ color: color.accent, fontFamily: fonts.heading, fontSize: compact ? 24 : 32 }}>.</Label></Label>
  </View>;
}

export function Button({ style, ...props }: PressableProps) {
  return <Pressable accessibilityRole="button" {...props} style={state => [
    ui.control, typeof style === 'function' ? style(state) : style,
    state.pressed && { opacity: 0.65 },
  ]} />;
}

export function Pending({ error, retry }: { error?: string; retry: () => void }) {
  return <View style={[ui.center, { flex: 1, padding: space.md, gap: space.sm }]}>
    {error ? <>
      <Label accessibilityRole="alert" style={{ textAlign: 'center' }}>{error}</Label>
      <Button onPress={retry}><Label style={{ color: color.accent }}>Try again</Label></Button>
    </> : <ActivityIndicator color={color.accent} accessibilityLabel="Loading" />}
  </View>;
}
