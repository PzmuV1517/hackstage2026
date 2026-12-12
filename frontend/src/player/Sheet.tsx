import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { X } from 'lucide-react-native';
import { Button, Label } from '../components/UI';
import { color, radius, space, ui } from '../theme';
import { Rise } from './Media';

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  return <Modal transparent animationType={still ? 'none' : 'fade'} onRequestClose={close}>
    <KeyboardAvoidingView style={[styles.backdrop, { paddingTop: insets.top + space.xl }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
      <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <View style={[ui.between, { paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.sm }]}>
          <Label accessibilityRole="header" style={[ui.heading, { flex: 1 }]} numberOfLines={1}>{title}</Label>
          <Button accessibilityLabel="Close" onPress={close}><X size={21} color={color.text} /></Button>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <Rise>{children}</Rise>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000b', justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { backgroundColor: color.surface, width: '100%', maxWidth: 560, maxHeight: '100%', borderColor: color.border,
    borderWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: 'hidden' },
});
