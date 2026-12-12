import { Image, StyleSheet, View } from 'react-native';
import { Play, Video } from 'lucide-react-native';
import { Label } from '../components/UI';
import { color, fonts, ui } from '../theme';
import type { Recording } from './CoordinateAdapter';

export function VideoCard({ video, count = 1, width = 60, height = 40, active, duration }: {
  video: Recording; count?: number; width?: number; height?: number; active?: boolean; duration?: number;
}) {
  const radius = width > 100 ? 14 : 9;
  return <View style={[ui.center, { width, height, borderRadius: radius, backgroundColor: '#361d51',
    borderColor: active ? color.accent : color.silver, borderWidth: 1.4, boxShadow: '0px 4px 8px #00000066' }]}>
    {video.thumbnailUrl && <Image resizeMode="cover" source={{ uri: video.thumbnailUrl }} style={[StyleSheet.absoluteFill,
      { borderRadius: radius - 1.5 }]} />}
    <View style={[ui.center, { backgroundColor: '#100d22b8', padding: height * 0.14, borderRadius: 40 }]}>
      <Play size={height * 0.28} fill={color.text} color={color.text} />
    </View>
    {duration !== undefined && <Label style={[ui.number, { position: 'absolute', right: 2, bottom: 1,
      backgroundColor: '#000a', fontSize: 8, borderRadius: 3, paddingHorizontal: 2 }]}>
      {Math.floor(duration / 60)}:{String(Math.floor(duration % 60)).padStart(2, '0')}
    </Label>}
    {count > 1 && <View style={[ui.row, { position: 'absolute', right: -9, top: -8, backgroundColor: color.accent,
      borderRadius: 14, paddingHorizontal: 5, paddingVertical: 3, gap: 2 }]}>
      <Video size={11} color={color.bg} /><Label style={{ color: color.bg, fontFamily: fonts.medium, fontSize: 10 }}>{count}</Label>
    </View>}
  </View>;
}
