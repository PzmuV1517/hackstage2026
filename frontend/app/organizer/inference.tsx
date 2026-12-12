// Debug page: run the vision classifier once on any video with a one-off prompt. Talks to vision/api.py directly
// (EXPO_PUBLIC_VISION_URL), not to the backend, and saves nothing. Web only, like the rest of the organizer pages.
import { useState } from 'react';
import { Image, TextInput, View } from 'react-native';
import { Film, Flag, Music, Play } from 'lucide-react-native';
import { getVisionSettings } from '../../src/api';
import { Label } from '../../src/components/UI';
import { useResource } from '../../src/hooks/useResource';
import { pickVideo, type Selection } from '../../src/player/pickVideo';
import { Action, Screen } from '../../src/player/Screen';
import { color, fonts, radius, space, ui } from '../../src/theme';

const visionUrl = process.env.EXPO_PUBLIC_VISION_URL?.replace(/\/+$/, '');

type Result = {
  accepted: boolean; festival?: boolean; usable?: boolean; completed?: boolean; tags: string[]; reason: string;
  frames: { timeS: number; url: string }[]; badFrames: { time: number; problem: string }[]; tookS: number;
};

export default function Inference() {
  const settings = useResource(getVisionSettings);
  const [prompt, setPrompt] = useState<string>();
  const [mission, setMission] = useState(false); // mission check: the prompt describes a brand mission, the model answers "completed"
  const [missionPrompt, setMissionPrompt] = useState('');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result>();
  const text = mission ? missionPrompt : prompt ?? settings.data?.prompt ?? '';

  async function choose() {
    setError('');
    try {
      const next = await pickVideo();
      if (next) setSelection(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t open the video.');
    }
  }

  async function run() {
    if (!selection) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      if (!visionUrl) throw new Error('Set EXPO_PUBLIC_VISION_URL to the vision API (vision/api.py).');
      const response = await fetch(visionUrl + '/test', {
        method: 'POST', body: selection.file as File,
        headers: { 'X-Prompt': encodeURIComponent(text), ...(mission && { 'X-Mode': 'mission' }) },
      }).catch(() => { throw new Error(`Could not reach the vision API at ${visionUrl}.`); });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Inference failed.');
    } finally {
      setBusy(false);
    }
  }

  return <Screen title="Inference debug">
    <Label style={ui.small}>Runs the classifier once on a video with the prompt below. Nothing is saved, and the prompt
      only applies to this run (save it in Classifier settings on the dashboard).</Label>
    <View style={ui.panel}>
      <View style={[ui.row, { gap: space.sm }]}>
        <Action label="Festival check" icon={Music} secondary={mission} disabled={busy} onPress={() => setMission(false)} />
        <Action label="Mission check" icon={Flag} secondary={!mission} disabled={busy} onPress={() => setMission(true)} />
      </View>
      <View style={ui.between}>
        <Label numberOfLines={1} style={{ flex: 1 }}>{selection?.name ?? 'No video chosen'}</Label>
        <Action label={selection ? 'Change video' : 'Choose video'} icon={Film} secondary disabled={busy} onPress={choose} />
      </View>
      <TextInput value={text} onChangeText={mission ? setMissionPrompt : setPrompt} multiline editable={!busy} accessibilityLabel="Prompt for this run"
        placeholder={mission ? 'Describe the mission and when it counts as completed. Tags: lines like "- tag_name: meaning"'
          : settings.error ? 'Empty uses the saved prompt' : 'Loading the saved prompt…'} placeholderTextColor={color.secondary}
        style={{ minHeight: 220, padding: space.lg, backgroundColor: color.bg, borderRadius: radius.md, color: color.text,
          fontSize: 15, fontFamily: fonts.body, textAlignVertical: 'top' }} />
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      <Action label={busy ? 'Running…' : 'Run inference'} icon={Play} disabled={!selection || busy || (mission && !text.trim())} onPress={run} />
    </View>
    {result && <View style={ui.panel}>
      <Label accessibilityLiveRegion="polite" style={[ui.heading, { color: result.accepted ? color.accent : color.sponsor }]}>
        {result.completed !== undefined ? (result.completed ? 'Mission completed' : 'Mission not completed')
          : result.accepted ? 'Accepted' : result.festival ? 'Rejected · unusable' : 'Rejected · not festival'}
      </Label>
      <Label style={ui.small}>
        {result.completed !== undefined ? `completed ${result.completed}` : `festival ${result.festival} · usable ${result.usable}`} · {result.tookS} s
      </Label>
      <Label>{result.reason}</Label>
      <Label style={ui.small}>Tags: {result.tags.join(', ') || '–'}</Label>
      <Label style={ui.small}>Frames the model saw</Label>
      <View style={[ui.row, { flexWrap: 'wrap', gap: space.sm }]}>
        {result.frames.map(f => {
          const bad = result.badFrames.find(b => Math.abs(b.time - f.timeS) < 0.05)?.problem;
          return <View key={f.timeS} style={{ gap: space.xs, alignItems: 'center' }}>
          <Image source={{ uri: f.url }} resizeMode="contain" accessibilityLabel={`Frame at ${f.timeS} s`}
            style={{ width: 140, height: 140, borderRadius: radius.sm, backgroundColor: color.bg }} />
          <Label style={[ui.small, bad && { color: color.sponsor }]}>{f.timeS} s{bad ? ` · ${bad}` : ''}</Label>
        </View>;
        })}
      </View>
    </View>}
  </Screen>;
}
