import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { View } from 'react-native';
import { Label } from '../components/UI';
import { color, radius, ui } from '../theme';

export function Original({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  const { status } = useEvent(player, 'statusChange', { status: player.status });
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
