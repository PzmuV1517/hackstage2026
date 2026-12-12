import Svg, { Circle, Path } from 'react-native-svg';
import { Heatmap } from './Heatmap';
import type { Festival, MapSnapshot } from '../../../contract/types';
import { color } from '../theme';

// Grid only. Replace this layer when the festival artwork is available.
export function Schematic({ festival, heat }: { festival: Festival; heat: MapSnapshot['videos'] }) {
  return <Svg width="100%" height="100%" viewBox="0 0 1000 1000" preserveAspectRatio="none">
    {Array.from({ length: 9 }, (_, i) => (i + 1) * 100).map(n =>
      <Path key={n} d={'M0 ' + n + 'h1000 M' + n + ' 0v1000'} stroke={color.road} strokeWidth={1} />
    )}
    {festival.stages.map(s => <Circle key={s.id} cx={1000 * s.x} cy={1000 * s.y} r={85}
      fill={color.accent} fillOpacity={0.05} stroke={color.accent} strokeOpacity={0.22} />)}
    <Heatmap videos={heat} />
  </Svg>;
}
