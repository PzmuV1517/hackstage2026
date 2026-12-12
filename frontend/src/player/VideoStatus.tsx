import { View } from 'react-native';
import { router } from 'expo-router';
import { Play, Radio } from 'lucide-react-native';
import type { RejectReason, Video } from '../../../contract/types';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { Action } from './Screen';
import { useVideoStatus } from './useVideoStatus';

const rejection: Record<RejectReason, string> = {
  missing_metadata: 'Location or recording time is missing. Choose the original from your camera roll.',
  outside_festival: 'The location or date falls outside the festival.',
  not_festival: 'We couldn’t identify festival footage in this video.',
  unusable: 'This looks like festival footage, but it’s too dark, blurry or shaky to use.',
  no_song_match: 'We couldn’t match this recording to a song in the setlist.',
  duplicate: 'This video has already been uploaded.',
  moderated: 'An organizer declined this video.',
  processing_failed: 'Processing failed. Please try uploading again.',
};

export function VideoStatus({ video: initial }: { video: Video }) {
  const { video, error, retry } = useVideoStatus(initial);
  const accepted = video.status === 'accepted';
  const rejected = video.status === 'rejected';
  const tags = video.tags.map(tag => tag.replace(/_/g, ' '));
  return <View style={{ gap: space.sm }}>
    <Label accessibilityLiveRegion="polite" style={{
      color: accepted ? color.accent : rejected ? color.sponsor : color.food, fontFamily: fonts.medium,
    }}>{accepted ? 'Accepted' : rejected ? 'Rejected' : 'Processing…'}</Label>
    {!!error && <Button onPress={retry}><Label style={{ color: color.sponsor }}>{error} Retry</Label></Button>}
    {rejected && video.rejectReason && <Label style={ui.small}>{rejection[video.rejectReason]}</Label>}
    {(accepted || rejected) && tags.length > 0 && <View accessible accessibilityLabel={`Tags: ${tags.join(', ')}`}
      style={[ui.row, { flexWrap: 'wrap', gap: space.xs }]}>
      {tags.map((tag, i) => <View key={i} style={{ backgroundColor: color.raised, borderRadius: radius.pill,
        paddingHorizontal: space.sm, paddingVertical: space.xs }}>
        <Label style={ui.small}>{tag}</Label>
      </View>)}
    </View>}
    {accepted && <View style={[ui.row, { flexWrap: 'wrap' }]}>
      {video.segments.map((segment, i) => <Action key={segment.songPlayId} icon={Radio}
        label={video.segments.length > 1 ? `Replay song ${i + 1}` : 'Multicam replay'}
        onPress={() => router.navigate({ pathname: '/replay', params: {
          songPlayId: segment.songPlayId, videoId: video.id, start: String(segment.songStartS),
        } })} />)}
      <Action icon={Play} secondary label="Play original" onPress={() =>
        router.navigate({ pathname: '/replay', params: { original: video.id } })} />
    </View>}
  </View>;
}
