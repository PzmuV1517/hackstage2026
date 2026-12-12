import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import jsQR from 'jsqr';
import { Label } from './UI';
import { Notice } from '../missions/Shared';
import { styles } from '../missions/styles';
import { color, radius } from '../theme';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

// Web: live webcam preview; each frame goes to the browser's BarcodeDetector, or jsQR where that is missing.
export function CodeCamera({ onCode }: { onCode: (code: string) => void }) {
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
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera unavailable. Type the code below.');
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(s => {
        if (done) return s.getTracks().forEach(t => t.stop());
        stream = s;
        video.srcObject = s;
        frame = requestAnimationFrame(read);
      })
      .catch(() => setError('Camera access was blocked. Allow the camera, or type the code below.'));
    return () => {
      done = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach(t => t.stop());
      video.remove();
    };
  }, []);
  if (Platform.OS !== 'web') return <Notice>Enter the code below.</Notice>;
  return <View style={{ gap: 10 }}>
    <View ref={box as never} style={{ width: '100%', aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000',
      borderWidth: 2, borderColor: color.accent }} />
    {error ? <Notice>{error}</Notice> : <Label style={styles.small}>Point the camera at the QR code.</Label>}
  </View>;
}
