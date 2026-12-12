import { useEffect, useRef, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Check, QrCode } from 'lucide-react-native';
import jsQR from 'jsqr';
import { scanChallenge } from '../../../src/api';
import { Label } from '../../../src/components/UI';
import { useObjective } from '../../../src/missions/MissionProvider';
import { CreditCounter, Missing, Notice, Page } from '../../../src/missions/Shared';
import { message } from '../../../src/missions/model';
import { styles } from '../../../src/missions/styles';
import { Pill } from '../../../src/player/Media';
import { color, fonts, radius } from '../../../src/theme';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

// Web: live webcam preview; each frame goes to the browser's BarcodeDetector, or jsQR where that is missing.
function Camera({ onCode }: { onCode: (code: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onCode);
  latest.current = onCode;
  const [error, setError] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const host = box.current!;
    const video = document.createElement('video');
    Object.assign(video, { muted: true, playsInline: true, autoplay: true });
    Object.assign(video.style, { width: '100%', height: '100%', objectFit: 'cover' });
    host.appendChild(video);
    const canvas = document.createElement('canvas');
    const Native = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    const detector = Native ? new Native({ formats: ['qr_code'] }) : null;
    let stream: MediaStream | undefined, frame = 0, done = false;
    async function read() {
      if (done) return;
      if (video.readyState >= 2) {
        let code: string | undefined;
        if (detector) code = (await detector.detect(video).catch(() => []))[0]?.rawValue;
        else {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(video, 0, 0);
          code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
        }
        if (code && !done) { done = true; latest.current(code); return; }
      }
      frame = requestAnimationFrame(read);
    }
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } })
      .then(s => { stream = s; video.srcObject = s; frame = requestAnimationFrame(read); })
      .catch(() => setError('Camera access was blocked. Allow the camera, or type the code below.'));
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach(t => t.stop());
      video.remove();
    };
  }, []);
  if (Platform.OS !== 'web') return <Notice>Type the code printed under the QR below.</Notice>;
  return <View style={{ gap: 10 }}>
    <View ref={box as never} style={{ width: '100%', aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000',
      borderWidth: 2, borderColor: color.accent }} />
    {error ? <Notice>{error}</Notice> : <Label style={styles.small}>Point the camera at the QR code.</Label>}
  </View>;
}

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
      {scanning && <Camera onCode={submit} />}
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
