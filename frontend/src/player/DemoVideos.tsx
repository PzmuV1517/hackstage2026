import { router } from 'expo-router';
import { Play } from 'lucide-react-native';
import { Button, Label } from '../components/UI';
import { color, ui } from '../theme';
import type { Preview } from './account';

export function DemoVideos({ videos }: { videos: Preview[] }) {
  return <>{videos.map(video => <Button key={video.id} style={[ui.row, { justifyContent: 'flex-start' }]}
    onPress={() => router.navigate({ pathname: '/replay', params: { preview: video.id } })}>
    <Play color={color.accent} size={20} />
    <Label numberOfLines={1} style={{ flex: 1 }}>{video.name}</Label>
  </Button>)}</>;
}
