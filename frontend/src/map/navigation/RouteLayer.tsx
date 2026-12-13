import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle } from 'react-native-reanimated';
import { Circle, Polyline, Svg } from 'react-native-svg';
import { H, W, userLocation } from '../MapGeometry';
import type { Camera } from '../useMapCamera';
import type { MissionPin } from './RouteCalculator';
import type { Route } from './Pathfinding';

const blue = '#1881ff';

export function RouteLayer({ pin, route, camera }: { pin: MissionPin; route?: Route; camera: Camera }) {
  const size = camera.fit * camera.detail.step / 2;
  const points = route?.points.map(p => p.x + ',' + p.y).join(' ');
  const end = route?.points.at(-1);
  const line = { points, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
    <Circle cx={pin.x} cy={pin.y} r={pin.radius} fill="#9228f5" fillOpacity={0.14}
      stroke="#4b146d" strokeWidth={3 / size} strokeOpacity={0.65} />
    <Circle cx={pin.x} cy={pin.y} r={pin.radius} fill="none" stroke="#f0caff"
      strokeWidth={1.7 / size} strokeDasharray={[6 / size, 4 / size]} />
    {end && !!route?.length && <>
      <Polyline {...line} stroke="#041431" strokeOpacity={0.86} strokeWidth={7 / size} />
      <Polyline {...line} stroke={blue} strokeWidth={4 / size} />
      <Circle cx={end.x} cy={end.y} r={5 / size} fill="#e1b1ff" stroke="#351355" strokeWidth={2 / size} />
    </>}
  </Svg>;
}

export function UserLocationMarker({ camera: { x, y, scale } }: { camera: Camera }) {
  const { x: px, y: py } = userLocation.position;
  const anchor = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value + px * scale.value }, { translateY: y.value + py * scale.value }],
  }));
  return <Animated.View entering={FadeIn.duration(200)} accessible pointerEvents="none" accessibilityLabel={userLocation.label}
    style={[{ position: 'absolute', top: -18, left: -18, width: 36, height: 36, zIndex: 10,
      justifyContent: 'center', alignItems: 'center', borderRadius: 18, backgroundColor: '#1881ff44' }, anchor]}>
    <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: blue, borderWidth: 3,
      borderColor: '#fff', boxShadow: '0 1px 5px #002459cc' }} />
  </Animated.View>;
}
