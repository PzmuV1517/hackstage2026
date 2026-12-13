import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View, type KeyDownEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { Check, ShieldCheck } from 'lucide-react-native';
import { currentAgreement } from '../api';
import { useResource } from '../hooks/useResource';
import { Press, spring } from '../components/AnimatedTabs';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { agree } from './account';
import { media, Pill, Rise } from './Media';
import { Sheet } from './Sheet';

const documents = {
  'Terms of Service': [],
  'Privacy Policy': [
    'We use your email, username, name, birthday and password verifier for your account. Your username accompanies your footage and may appear in clip credits. We record the agreement version and time of acceptance. Sessions last up to 30 days.',
    'Recordings may contain faces, voices, capture times and precise location. We use footage and metadata to verify festival coverage, locate angles on the map and sync replays. People who can access replay or media links can see the associated footage. Shared copies may persist.',
    'Accepting the content license does not give blanket permission to process personal data. Personal data needs a separate applicable legal basis for each purpose.',
    'Manage recordings and clips in Your moments. Use Profile settings to request access, correction, erasure, restriction or review of a content issue. Requests are recorded for manual review.',
  ],
};
type DocumentName = keyof typeof documents;

export function LegalLinks({ terms }: { terms?: string }) {
  const [open, setOpen] = useState<DocumentName>();
  const lines = open === 'Terms of Service' ? terms?.split('\n\n') :
    open ? documents[open] : undefined;
  return <View>
    <View style={[ui.row, { flexWrap: 'wrap', gap: space.md }]}>
      {(Object.keys(documents) as DocumentName[]).map(title =>
        <Button key={title} accessibilityRole="link" aria-expanded={open === title} accessibilityState={{ expanded: open === title }}
          onPress={() => setOpen(open === title ? undefined : title)}>
          <Label style={styles.link}>{title}</Label>
        </Button>)}
    </View>
    {open && <Rise key={open}>
      <Label accessibilityRole="header" style={ui.heading}>{open}</Label>
      <Label style={[ui.small, { color: color.food }]}>Draft for professional review before launch</Label>
      {lines ? lines.map(line => <Label key={line} style={styles.copy}>{line}</Label>) :
        <Label style={styles.copy}>Waiting for agreement…</Label>}
      <Button onPress={() => setOpen(undefined)}><Label style={styles.link}>Close document</Label></Button>
    </Rise>}
  </View>;
}

const wording = 'I agree that Crowdly may store, process, edit, synchronize and combine my uploaded videos to create and display festival replays and collaborative clips, as described in the Terms of Service.';

// React Native Web handles Enter on all pressables, but Space only on buttons.
export function spaceKey(activate: () => void) {
  return (event: KeyDownEvent) => {
    const key = event.nativeEvent;
    if (Platform.OS !== 'web' || key.key !== ' ') return;
    event.preventDefault();
    if (!('repeat' in key && key.repeat)) activate();
  };
}

export function AgreementCard({ checked, change, disabled, terms }: {
  checked: boolean; change: (value: boolean) => void; disabled: boolean; terms?: string;
}) {
  const still = useReducedMotion();
  const check = useSharedValue(Number(checked));
  useEffect(() => {
    check.value = still ? Number(checked) : withSpring(Number(checked), spring);
  }, [checked, still]);
  const motion = useAnimatedStyle(() => ({ transform: [{ scale: check.value }] }));
  return <View style={[styles.card, checked && { borderColor: color.accent }]}>
    <View style={ui.row}>
      <ShieldCheck size={21} color={color.accent} />
      <Label style={{ flex: 1, fontFamily: fonts.medium, lineHeight: 21 }}>Content Usage Agreement <Label style={styles.required}>— Required</Label></Label>
    </View>
    <Press accessibilityRole="checkbox" accessibilityLabel={wording} aria-checked={checked} accessibilityState={{ checked, disabled }}
      onKeyDown={spaceKey(() => { if (!disabled) change(!checked); })}
      disabled={disabled} onPress={() => change(!checked)} style={[ui.row, { alignItems: 'flex-start', minHeight: 44 }]}>
      <View style={[styles.box, checked && { backgroundColor: color.accent, borderColor: color.accent }]}>
        <Animated.View style={motion}><Check color={color.bg} size={17} strokeWidth={3} /></Animated.View>
      </View>
      <Label style={[styles.copy, { flex: 1 }]}>{wording}</Label>
    </Press>
    <Label style={media.sub}>You retain ownership of your original recordings.</Label>
    <LegalLinks terms={terms} />
  </View>;
}

export function AgreementPrompt({ close }: { close: () => void }) {
  const agreement = useResource(currentAgreement);
  const [checked, set] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    if (!checked || busy || !agreement.data) return;
    setBusy(true);
    try { await agree(agreement.data.version); close(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t save your agreement.'); }
    finally { setBusy(false); }
  }
  return <Sheet title="Before you contribute" close={() => { if (!busy) close(); }}>
    <Label style={media.sub}>Review version {agreement.data?.version ?? '…'} before uploading or creating a clip. This covers your existing and future uploads from now on. You can keep using your account without accepting.</Label>
    <AgreementCard checked={checked} change={set} disabled={busy || !agreement.data} terms={agreement.data?.document} />
    {!!agreement.error && <Pill label="Retry agreement" onPress={agreement.retry} />}
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    <Pill label={busy ? 'Saving…' : 'Accept agreement'} icon={ShieldCheck} disabled={!checked || busy} onPress={save} />
  </Sheet>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.bg, borderRadius: radius.md, padding: space.md, paddingBottom: space.xs,
    borderWidth: 1, borderColor: color.border, gap: space.md },
  box: { ...ui.center, width: 23, height: 23, borderRadius: 7, borderWidth: 1.5, borderColor: color.secondary },
  copy: { fontSize: 14, lineHeight: 21 },
  required: { color: color.accent, fontSize: 13, fontFamily: fonts.medium },
  link: { fontFamily: fonts.medium, fontSize: 13, textDecorationLine: 'underline', color: color.accent },
});
