import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Play } from 'lucide-react-native';
import type { MapSnapshot } from '../../../contract/types';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, ui } from '../theme';
import { clock } from '../utils/time';

type VideoPoint = MapSnapshot['videos'][number];

function Thumbnail({ video }: { video: VideoPoint }) {
  const [failed, setFailed] = useState(false);
  return <View style={[styles.thumb, ui.center]}>
    {video.thumbnailUrl && !failed && <Image source={{ uri: video.thumbnailUrl }} onError={() => setFailed(true)}
      style={StyleSheet.absoluteFill} />}
    <View style={[ui.center, styles.play]}><Play color={color.text} fill={color.text} size={12} /></View>
  </View>;
}

type Point = { x: number; y: number };
type Props = {
  snapshot: MapSnapshot;
  markers: Point[];
  position: (p: Point) => { left: number; top: number };
  w: number;
  h: number;
  setPreview: (info: { title: string; detail: string }) => void;
};

export function VideoMarkers({ snapshot, markers, position, w, h, setPreview }: Props) {
  const groups: VideoPoint[][] = [];
  for (const video of snapshot.videos) {
    const group = groups.find(([v]) => Math.abs(v.x - video.x) * w < 70 && Math.abs(v.y - video.y) * h < 60);
    if (group) group.push(video);
    else groups.push([video]);
  }
  return <>
    {groups.map(group => {
      const v = group[0];
      const title = group.length > 1 ? `${group.length} videos` : 'Video';
      const crowded = markers.some(p => Math.abs(p.x - v.x) * w < 60 && Math.abs(p.y - v.y) * h < 64);
      return <View key={v.videoId} style={[{ position: 'absolute' }, position(v)]}>
        <View style={styles.anchor} />
        <Button accessibilityLabel={`${title} · ${group.map(g => g.videoId).join(', ')}`}
          style={[styles.video, crowded && { top: 20 }]}
          onPress={() => setPreview({ title: `${title} · ${clock(snapshot.at)}`,
            detail: group.map(g => g.videoId).join('  ·  ') + `  /  ${snapshot.windowS / 60} min window` })}>
          <Thumbnail video={v} />
          {group.length > 1 && <View style={[styles.count, ui.center]}><Label style={styles.countText}>{group.length}</Label></View>}
        </Button>
      </View>;
    })}
  </>;
}

const styles = StyleSheet.create({
  video: { position: 'absolute', left: -31, top: 5, width: 62, height: 46 },
  thumb: { width: '100%', height: '100%', overflow: 'hidden', backgroundColor: color.raised, borderWidth: 2, borderColor: color.text, borderRadius: radius.md },
  play: { width: 24, height: 24, borderRadius: 12, backgroundColor: color.scrim },
  anchor: { position: 'absolute', width: 9, height: 9, left: -4, top: -4, backgroundColor: color.text, borderRadius: 5 },
  count: { position: 'absolute', right: -7, top: -8, width: 22, height: 22, borderRadius: 11, backgroundColor: color.accent },
  countText: { fontFamily: fonts.medium, fontSize: 13, color: color.bg },
});
