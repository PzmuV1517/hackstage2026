import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { H, W, heatmap, type Point } from './MapGeometry';
import { palette } from './MapControls';

// One small indexed PNG for the whole field. A stored DEFLATE block avoids
// native modules, a canvas, and per-pixel React elements. Raw size < 64 KiB.
function indexedImage(width: number, height: number, bytes: Uint8Array) {
  const output = [137, 80, 78, 71, 13, 10, 26, 10];
  const word = (v: number) => [v >>> 24, v >>> 16 & 255, v >>> 8 & 255, v & 255];
  function chunk(name: string, data: number[]) {
    let crc = -1;
    output.push(...word(data.length));
    for (const byte of [...name.split('').map(s => s.charCodeAt(0)), ...data]) {
      output.push(byte);
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    output.push(...word(~crc));
  }
  chunk('IHDR', [...word(width), ...word(height), 8, 3, 0, 0, 0]);
  const rgb = palette.map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  const ramp: number[] = [];
  const alpha: number[] = [];
  for (let i = 0; i < 256; i++) {
    const t = i / 255 * (rgb.length - 1);
    const j = Math.min(Math.floor(t), rgb.length - 2);
    rgb[j].forEach((a, k) => ramp.push(Math.round(a + (rgb[j + 1][k] - a) * (t - j))));
    alpha.push(Math.round(Math.min(i * 3, 154 + i * 0.39)));
  }
  chunk('PLTE', ramp);
  chunk('tRNS', alpha);
  const n = bytes.length;
  let a = 1, b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  chunk('IDAT', [120, 1, 1, n & 255, n >> 8, ~n & 255, ~n >> 8 & 255, ...bytes, ...word(b << 16 | a)]);
  chunk('IEND', []);
  // Hermes versions differ in which browser encoding globals they supply.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let uri = 'data:image/png;base64,';
  for (let i = 0; i < output.length; i += 3) {
    const n = output[i] << 16 | output[i + 1] << 8 | output[i + 2];
    uri += alphabet[n >>> 18] + alphabet[n >>> 12 & 63]
      + (i + 1 < output.length ? alphabet[n >>> 6 & 63] : '=')
      + (i + 2 < output.length ? alphabet[n & 63] : '=');
  }
  return uri;
}

type Sample = Point & { weight?: number };

function heatField(points: Sample[], radius = 44) {
  const w = Math.ceil(heatmap.requestedGridWidth), h = Math.ceil(heatmap.requestedGridHeight);
  const dx = W / w, dy = H / h;
  const field = new Float32Array((w + 1) * h);
  let peak = Number.EPSILON;
  for (const { x, y, weight = 1 } of points) {
    const reach = 3 * radius;
    for (let j = Math.max(0, Math.floor((y - reach) / dy)); j < Math.min(h, (y + reach) / dy); j++) {
      for (let i = Math.max(0, Math.floor((x - reach) / dx)); i < Math.min(w, (x + reach) / dx); i++) {
        const d2 = ((i + 0.5) * dx - x) ** 2 + ((j + 0.5) * dy - y) ** 2;
        const index = j * (w + 1) + i + 1; // first byte of every scanline is the PNG filter
        field[index] += weight * Math.exp(-d2 / (2 * radius * radius));
        peak = Math.max(peak, field[index]);
      }
    }
  }
  return indexedImage(w, h, Uint8Array.from(field, v => Math.round(255 * v / peak)));
}

export const Heatmap = memo(function Heatmap({ points, opacity }: { points: Sample[]; opacity: number }) {
  // Polls can replace every record with an identical sample. Ignore identity and metadata.
  const key = useMemo(() => points.map(p => [p.x, p.y, p.weight ?? 1].join(',')).join('|'), [points]);
  const source = useMemo(() => key ? { uri: heatField(points) } : undefined, [key]);
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(opacity, { duration: 280 }) }));
  return <Animated.View style={[StyleSheet.absoluteFill, fade]}>
    {source && <Animated.Image key={key} source={source} resizeMode="stretch"
      entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={{ width: W, height: H }} />}
  </Animated.View>;
});
