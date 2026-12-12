import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedProps, useAnimatedStyle, useDerivedValue,
  useSharedValue, withTiming } from 'react-native-reanimated';
import { Path, Svg } from 'react-native-svg';
import { H, W } from '../MapGeometry';
import type { Camera } from '../useMapCamera';
import type { Navigation } from './useMissionNavigation';
import { pointAt, type Route } from './Pathfinding';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const blue = '#1881ff';

export function RouteLayer({ route, camera, travel }: { route: Route; camera: Camera; travel: number }) {
  const draw = useSharedValue(0);
  const covered = useSharedValue(travel);
  const first = route.points[0], last = route.points.at(-1);
  // A refresh can return an identical path with a new object identity.
  useEffect(() => {
    draw.value = 0;
    draw.value = withTiming(route.length, { duration: 540 });
  }, [route.length, first?.x, first?.y, last?.x, last?.y]);
  useEffect(() => {
    covered.value = withTiming(travel, { duration: 345, easing: Easing.linear });
  }, [travel]);

  // The terrain's parent handles every camera transform. Compensate for zoom
  // at the camera's detail thresholds so the stroke stays readable.
  const size = camera.fit * camera.detail.step / 2;
  function path(from: number, to: number) {
    'worklet';
    if (to <= from) return 'M0 0';
    const a = pointAt(route, from), b = pointAt(route, to);
    let d = 'M' + a.x + ' ' + a.y;
    for (let i = 1; i < route.points.length; i++) {
      if (route.offsets[i] <= from || route.offsets[i] >= to) continue;
      const p = route.points[i];
      d += 'L' + p.x + ' ' + p.y;
    }
    return d + 'L' + b.x + ' ' + b.y;
  }
  const remaining = useDerivedValue(() => path(covered.value, draw.value));
  const outline = useAnimatedProps(() => ({ d: remaining.value }));
  const line = useAnimatedProps(() => ({ d: remaining.value }));
  const done = useAnimatedProps(() => ({ d: path(0, covered.value) }));
  const common = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
    <AnimatedPath {...common} animatedProps={done} stroke="#9ab4dc" strokeOpacity={0.68} strokeWidth={3 / size} />
    <AnimatedPath {...common} animatedProps={outline} stroke="#041431" strokeOpacity={0.86} strokeWidth={6.8 / size} />
    <AnimatedPath {...common} animatedProps={line} stroke={blue} strokeWidth={4.1 / size} />
  </Svg>;
}

export function UserLocationMarker({ nav, camera: { x, y, scale } }: { nav: Navigation; camera: Camera }) {
  const position = nav.position!;
  const px = useSharedValue(position.x);
  const py = useSharedValue(position.y);
  const radius = nav.demo ? 0 : position.accuracy / nav.metresPerUnit!;
  const bearing = position.bearing;
  useEffect(() => {
    const animation = { duration: 345, easing: Easing.linear };
    px.value = withTiming(position.x, animation);
    py.value = withTiming(position.y, animation);
  }, [position.x, position.y]);
  const anchor = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value + px.value * scale.value }, { translateY: y.value + py.value * scale.value }],
  }));
  const halo = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(Math.max(1, radius * scale.value / 20), { duration: 210 }) }],
  }));
  return <Animated.View entering={FadeIn.duration(240)} accessible pointerEvents="none"
    accessibilityLabel={nav.demo ? 'Simulated position' : 'Your GPS position'}
    style={[{ position: 'absolute', top: -20, left: -20, width: 40, height: 40,
      justifyContent: 'center', alignItems: 'center' }, anchor]}>
    <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: 20, backgroundColor: '#1881ff40',
      borderWidth: 1, borderColor: '#60b3ff66' }, halo]} />
    {bearing !== undefined && <View style={[StyleSheet.absoluteFill, { alignItems: 'center', transform: [{ rotate: bearing + 'deg' }] }]}>
      <View style={{ borderLeftWidth: 7, borderRightWidth: 7, borderBottomWidth: 10,
        borderColor: 'transparent', borderBottomColor: '#80ccff' }} />
    </View>}
    <View style={{ width: 17, height: 17, borderRadius: 9, backgroundColor: blue, borderWidth: 2.5,
      borderColor: '#fff', boxShadow: '0 1px 5px #002459cc' }} />
  </Animated.View>;
}
