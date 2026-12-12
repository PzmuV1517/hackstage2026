import { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import type { MapSnapshot } from '../../../contract/types';
import { color } from '../theme';

export function Heatmap({ videos }: { videos: MapSnapshot['videos'] }) {
  return <>
    <Defs>
      <RadialGradient id="density">
        <Stop offset="0" stopColor={color.food} stopOpacity={0.9} />
        <Stop offset="1" stopColor={color.accent} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    {videos.map(v => <Ellipse key={v.videoId} cx={v.x * 1000} cy={v.y * 1000} rx={115} ry={180} fill="url(#density)" />)}
  </>;
}
