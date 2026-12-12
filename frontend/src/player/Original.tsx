import { useEffect } from 'react';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { View } from 'react-native';
import { Label } from '../components/UI';
import { color, radius, ui } from '../theme';

export function Original({ uri, onDuration }: { uri: string; onDuration?: (duration: number) => void }) {
  const player = useVideoPlayer(uri);
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  useEffect(() => {
    if (!onDuration) return;
    if (player.duration > 0 && Number.isFinite(player.duration)) onDuration(player.duration);
    const sub = player.addListener('sourceLoad', ({ duration }) => {
      if (duration > 0 && Number.isFinite(duration)) onDuration(duration);
    });
    return () => sub.remove();
  }, [player, status, onDuration]);
  return <View style={{ gap: 8 }}>
    <View style={{ aspectRatio: 16 / 9, backgroundColor: color.bg, overflow: 'hidden', borderRadius: radius.md }}>
      <VideoView style={{ width: '100%', height: '100%' }} player={player} contentFit="contain"
        playsInline fullscreenOptions={{ enable: true }} />
    </View>
    {status === 'error' && <Label accessibilityRole="alert" style={ui.small}>
      This device couldn’t play the original video.
    </Label>}
  </View>;
}
