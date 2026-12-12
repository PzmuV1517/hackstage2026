import type { ComponentRef, ReactNode, Ref } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';

export function Screen({ title, children, action, scrollRef }: {
  title: string; children: ReactNode; action?: ReactNode; scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  return <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content}>
    <View style={ui.between}>
      <Label accessibilityRole="header" style={ui.title}>{title}</Label>
      {action}
    </View>
    {children}
  </ScrollView>;
}

type ActionProps = {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
};

export function Action({ label, icon: Icon, onPress, disabled, secondary }: ActionProps) {
  const tint = secondary ? color.text : color.bg;
  return <Button onPress={onPress} disabled={disabled} accessibilityState={{ disabled }}
    style={[ui.row, styles.action, secondary && { backgroundColor: color.raised }, disabled && { opacity: 0.5 }]}>
    <Icon size={19} color={tint} />
    <Label style={{ color: tint, fontFamily: fonts.medium }}>{label}</Label>
  </Button>;
}

const styles = StyleSheet.create({
  content: { alignSelf: 'center', width: '100%', maxWidth: 760, padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  action: { backgroundColor: color.accent, paddingHorizontal: space.lg, borderRadius: radius.pill, minHeight: 48 },
});
