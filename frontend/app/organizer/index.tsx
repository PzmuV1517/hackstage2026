import { Breakdown } from '../../src/components/Breakdown';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import type { RejectReason } from '../../../contract/types';
import { getDashboard, USE_MOCKS } from '../../src/api';
import { Label, Pending } from '../../src/components/UI';
import { useResource } from '../../src/hooks/useResource';
import { breakpoint, space, ui } from '../../src/theme';
import { clock, date } from '../../src/utils/time';

const reasons = {
  missing_metadata: 'Missing metadata', outside_festival: 'Outside festival', not_festival: 'Non-festival footage',
  no_song_match: 'No song match', duplicate: 'Duplicate', moderated: 'Organizer removal', processing_failed: 'Processing failed',
};

export default function Dashboard() {
  const wide = useWindowDimensions().width >= breakpoint.desktop;
  const result = useResource(getDashboard);
  if (!result.data) return <Pending {...result} />;
  const { videos, locationSources, rejectReasons, songPlays, topMoments } = result.data;
  const stats = {
    'Total uploads': videos.total, Accepted: videos.accepted, Processing: videos.processing, Rejected: videos.rejected,
    'Acceptance rate': videos.total ? `${(videos.accepted / videos.total * 100).toFixed(1)}%` : '—',
  };
  return <ScrollView contentContainerStyle={{ padding: wide ? space.xxl : space.lg, maxWidth: 1240, width: '100%', alignSelf: 'center', gap: space.xl }}>
    <Label accessibilityRole="header" style={ui.title}>Organizer dashboard</Label>
    <Label style={ui.small}>{USE_MOCKS ? 'Mock data' : 'Live data'} · Development access without authentication</Label>
    <View style={[ui.panel, { flexDirection: 'row', flexWrap: 'wrap' }]}>
      {Object.entries(stats).map(([name, value]) => <View key={name} style={{ flexGrow: 1, flexBasis: 120, gap: space.xs }}>
        <Label style={ui.small}>{name}</Label>
        <Label style={[ui.title, ui.number]}>{value}</Label>
      </View>)}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
      <Breakdown title="Localization sources" rows={[['Metadata', locationSources.metadata], ['AprilTag', locationSources.apriltag]]} />
      <Breakdown title="Rejection reasons" rows={Object.entries(rejectReasons).map(([key, count]) => [reasons[key as RejectReason], count])} />
      <Breakdown title="Top moments" rows={topMoments.map(m => {
        const song = songPlays.find(s => s.songPlayId === m.songPlayId);
        return [[date(m.at), clock(m.at), song?.title].filter(Boolean).join(' · '), `${m.count} videos`];
      })} />
      <Breakdown title="Song coverage" rows={songPlays.map(s => [`${s.title} · ${s.artist}`, `${s.cameras} cameras`])} />
    </View>
  </ScrollView>;
}
