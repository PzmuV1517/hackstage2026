import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Check, QrCode } from 'lucide-react-native';
import { CodeCamera } from '../../../src/components/CodeCamera';
import { scanChallenge } from '../../../src/api';
import { Label } from '../../../src/components/UI';
import { useObjective } from '../../../src/missions/MissionProvider';
import { CreditCounter, Missing, Notice, Page } from '../../../src/missions/Shared';
import { message } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { Pill } from '../../../src/player/Media';
import { color, fonts, radius } from '../../../src/theme';

export default function Scan() {
  const { item, missing, update } = useObjective();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(true);
  const challenge = item?.kind === 'tiktok' ? item.challenge : undefined;
  const passed = challenge?.claim?.status === 'passed';

  async function submit(value: string) {
    if (!challenge || busy) return;
    setBusy(true);
    setError('');
    setScanning(false);
    try { update(await scanChallenge(challenge.id, value)); }
    catch (e) { setError(message(e)); setScanning(true); }
    finally { setBusy(false); }
  }

  return <Page title="Scan QR code">
    {!challenge ? <Missing error={missing} accountRequired /> : passed ? <View style={{ gap: 16, alignItems: 'center', paddingTop: 20 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Check size={34} color={color.bg} strokeWidth={3} />
      </View>
      <Label style={styles.title}>Mission complete</Label>
      <CreditCounter large value={challenge.claim!.points} />
      <Label style={[styles.body, { textAlign: 'center' }]}>{challenge.title} · QR code scanned.</Label>
      <Pill label="Back to missions" onPress={() => router.dismissTo('/missions')} />
    </View> : <View style={{ gap: 16 }}>
      <Label style={styles.section}>{challenge.title}</Label>
      <Label style={styles.body}>{challenge.description}</Label>
      {scanning && <CodeCamera onCode={submit} />}
      {!!error && <Notice>{error}</Notice>}
      <View style={{ gap: 8 }}>
        <Label style={styles.small}>Or type the code</Label>
        <TextInput value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="CROWDLY-…"
          placeholderTextColor={color.muted} onSubmitEditing={() => submit(code)}
          style={{ color: color.text, fontFamily: fonts.medium, borderWidth: 1, borderColor: '#413e46', borderRadius: radius.md,
            paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 }} />
        <Pill label={busy ? 'Checking…' : 'Submit code'} icon={QrCode} disabled={busy || !code.trim()} onPress={() => submit(code)} />
      </View>
    </View>}
  </Page>;
}
