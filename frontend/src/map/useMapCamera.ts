import { useEffect, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation, clamp, useAnimatedReaction, useAnimatedStyle, useReducedMotion,
  useSharedValue, withDecay, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { H, W, presentation, type Point } from './MapGeometry';

const MAX = 9;
const travel = { duration: 380 };

// Translation is in viewport points. Scale is viewport points per world unit.
function bounds(size: number, length: number, scale: number, inset: number) {
  'worklet';
  const rest = size - length * scale;
  // When the whole image fits, share unused space with the search toolbar first.
  const offset = Math.min(rest, (rest + inset) / 2);
  return (rest < 0 ? [rest, 0] : [offset, offset]) as [number, number];
}

export function useMapCamera(width: number, height: number, collapsed: number, sheet: number) {
  const fit = Math.max(0.08, Math.min((width - 20) / W, (height - collapsed - 92) / H));
  const top = 61;
  const room = Math.max(64, height - sheet - top);
  const centerY = top + room / 2;
  const reduced = useReducedMotion();
  // Keep the four stages and their screen-sized labels inside the opening view.
  const initial = Math.max(fit, Math.min(width / 960, room / 705, fit * 3));
  const scale = useSharedValue(initial);
  const x = useSharedValue(clamp(width / 2 - presentation.initialFocus.x * initial, ...bounds(width, W, initial, 0)));
  const y = useSharedValue(clamp(centerY - presentation.initialFocus.y * initial, ...bounds(room + top, H, initial, top)));
  const pinch = useSharedValue({ x: 0, y: 0, scale: 1 });
  const [detail, setDetail] = useState({ step: Math.floor(initial / fit * 2), column: 0, row: 0 });

  function stop() {
    'worklet';
    cancelAnimation(x);
    cancelAnimation(y);
    cancelAnimation(scale);
  }
  function move(tx: number, ty: number, s: number, smooth = false) {
    'worklet';
    const left = clamp(tx, ...bounds(width, W, s, 0));
    const upper = clamp(ty, ...bounds(room + top, H, s, top));
    x.value = smooth ? withTiming(left, travel) : left;
    y.value = smooth ? withTiming(upper, travel) : upper;
    scale.value = smooth ? withTiming(s, travel) : s;
  }
  function zoom(factor: number, fx = width / 2, fy = centerY, smooth = true, dx = 0, dy = 0) {
    'worklet';
    stop();
    const s = clamp(scale.value * factor, fit, fit * MAX);
    const ratio = s / scale.value;
    move(fx - (fx - dx - x.value) * ratio, fy - (fy - dy - y.value) * ratio, s, smooth);
  }
  function focus(point: Point, level?: number, cover = sheet) {
    const s = level ? level * fit : Math.max(fit * 3, scale.value);
    const space = height - cover - top;
    const ty = top + space / 2 - point.y * s;
    const left = clamp(width / 2 - point.x * s, ...bounds(width, W, s, 0));
    const upper = clamp(ty, ...bounds(space + top, H, s, top));
    x.value = withTiming(left, travel);
    y.value = withTiming(upper, travel);
    scale.value = withTiming(s, travel);
  }
  function overview(cover: number) {
    scale.value = withTiming(fit, travel);
    x.value = withTiming((width - W * fit) / 2, travel);
    y.value = withTiming(top + (height - cover - top - H * fit) / 2, travel);
  }

  function frame(points: Point[], cover: number) {
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), right = Math.max(...xs);
    const upper = Math.min(...ys), lower = Math.max(...ys);
    const space = height - cover - top;
    const s = clamp(Math.min((width - 132) / Math.max(1, right - left),
      (space - 96) / Math.max(1, lower - upper)), fit, fit * 3);
    focus({ x: (left + right) / 2, y: (upper + lower) / 2 }, s / fit, cover);
  }

  function resize(cover: number) {
    const space = height - cover;
    y.value = withTiming(clamp(y.value + (sheet - cover) / 2, ...bounds(space, H, scale.value, top)), travel);
  }

  const viewport = useSharedValue({ width: 0, centerY: 0, fit });
  useEffect(() => {
    const old = viewport.value;
    if (old.width) {
      const ratio = fit / old.fit;
      move(width / 2 - (old.width / 2 - x.value) * ratio,
        centerY - (old.centerY - y.value) * ratio, scale.value * ratio);
    }
    viewport.value = { width, centerY, fit };
  }, [width, height, fit]);

  // React only recomputes clustering and culling when crossing a zoom or pan cell.
  useAnimatedReaction(() => ({
    step: Math.floor(scale.value / fit * 2 + 0.001),
    column: Math.round(x.value / 100), row: Math.round(y.value / 100),
  }), (a, b) => {
    if (a.step !== b?.step || a.column !== b?.column || a.row !== b?.row) scheduleOnRN(setDetail, a);
  });
  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));
  const pan = Gesture.Pan().minDistance(4).averageTouches(true)
    .onBegin(() => { stop(); })
    .onChange(e => {
      if (e.numberOfPointers === 1) move(x.value + e.changeX, y.value + e.changeY, scale.value);
    }).onEnd(e => {
      if (reduced || e.numberOfPointers > 1) return;
      const vertical = bounds(room + top, H, scale.value, top);
      x.value = withDecay({ velocity: e.velocityX, clamp: bounds(width, W, scale.value, 0), deceleration: 0.995 });
      y.value = withDecay({ velocity: e.velocityY, clamp: vertical, deceleration: 0.995 });
    });
  const magnify = Gesture.Pinch().onStart(e => {
    stop();
    pinch.value = { x: e.focalX, y: e.focalY, scale: e.scale };
  }).onUpdate(e => {
    const last = pinch.value;
    zoom(e.scale / last.scale, e.focalX, e.focalY, false, e.focalX - last.x, e.focalY - last.y);
    pinch.value = { x: e.focalX, y: e.focalY, scale: e.scale };
  });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd((e, ok) => {
    if (ok) zoom(1.7, e.x, e.y);
  });
  return { width, height, fit, x, y, scale, transform, detail, focus, frame, overview, zoom, resize,
    gesture: Gesture.Simultaneous(pan, magnify, doubleTap) };
}

export type Camera = ReturnType<typeof useMapCamera>;
