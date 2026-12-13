import { useState } from 'react';
import { Breakdown } from '../../src/components/Breakdown';
import { ScrollView, TextInput, View, useWindowDimensions } from 'react-native';
import { RotateCcw, Save } from 'lucide-react-native';
import type { RejectReason } from '../../../contract/types';
import { getDashboard, getVisionSettings, saveVisionSettings, USE_MOCKS } from '../../src/api';
import { Label, Pending } from '../../src/components/UI';
import { useResource } from '../../src/hooks/useResource';
import { useAccount } from '../../src/player/account';
import { Action } from '../../src/player/Screen';
import { breakpoint, color, fonts, radius, space, ui } from '../../src/theme';
import { clock, date } from '../../src/utils/time';

const reasons = {
  missing_metadata: 'Missing metadata', outside_festival: 'Outside festival', not_festival: 'Non-festival footage', unusable: 'Unusable footage',
  no_song_match: 'No song match', duplicate: 'Duplicate', moderated: 'Organizer removal', processing_failed: 'Processing failed',
};

export default function Dashboard() {
  const wide = useWindowDimensions().width >= breakpoint.desktop;
  const account = useAccount();
  const result = useResource(getDashboard);
  if (!result.data) return <Pending {...result} />;
  const { videos, locationSources, rejectReasons, songPlays, topMoments } = result.data;
  const stats = {
    'Total uploads': videos.total, Accepted: videos.accepted, Processing: videos.processing, Rejected: videos.rejected,
    'Acceptance rate': videos.total ? `${(videos.accepted / videos.total * 100).toFixed(1)}%` : '—',
  };
  return <ScrollView contentContainerStyle={{ padding: wide ? space.xxl : space.lg, maxWidth: 1240, width: '100%', alignSelf: 'center', gap: space.xl }}>
    <Label accessibilityRole="header" style={ui.title}>Organizer dashboard</Label>
    <Label style={ui.small}>{USE_MOCKS ? 'Mock data' : result.data.demo ? 'Demo data' : 'Server data'} · Current festival · All activity</Label>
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
    {account?.user?.role === 'admin' && (result.data.vision === false
      ? <Label style={ui.small}>Video classifier unavailable. No vision service is configured.</Label>
      : <ClassifierSettings />)}
  </ScrollView>;
}

function ClassifierSettings() {
  const settings = useResource(getVisionSettings);
  const [prompt, setPrompt] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function save(next: string) {
    setSaving(true);
    setError('');
    setSaved('');
    try {
      setPrompt((await saveVisionSettings(next)).prompt);
      setSaved(next ? 'Saved' : 'Default restored');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the prompt.');
    } finally {
      setSaving(false);
    }
  }

  const text = prompt ?? settings.data?.prompt ?? '';
  return <View style={ui.panel}>
    <Label style={ui.heading}>Classifier settings</Label>
    <Label style={ui.small}>Instructions the vision classifier follows. Changes apply to the next uploads.</Label>
    {settings.data ? <>
      <TextInput value={text} onChangeText={value => { setPrompt(value); setSaved(''); }} multiline
        accessibilityLabel="Classifier prompt" editable={!saving} style={{ minHeight: 220, padding: space.lg,
          backgroundColor: color.bg, borderRadius: radius.md, color: color.text, fontSize: 15, fontFamily: fonts.body, textAlignVertical: 'top' }} />
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      {!!saved && <Label accessibilityLiveRegion="polite" style={{ color: color.accent }}>{saved}</Label>}
      <View style={[ui.row, { flexWrap: 'wrap' }]}>
        <Action label={saving ? 'Saving…' : 'Save'} icon={Save} disabled={saving} onPress={() => save(text)} />
        <Action label="Restore default" icon={RotateCcw} secondary disabled={saving} onPress={() => save('')} />
      </View>
    </> : <Pending {...settings} />}
  </View>;
}
