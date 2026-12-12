import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { ArrowUpFromLine, Check, CircleAlert, Film, MapPin, CalendarDays, Play, Plus, Replace, X } from 'lucide-react-native';
import type { Video } from '../../../../contract/types';
import { getFestival, getPerformances, uploadVideo, USE_MOCKS } from '../../../src/api';
import { Button, Label } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { addPreview, hasAgreement, useAccount } from '../../../src/player/account';
import { AgreementPrompt } from '../../../src/player/Agreement';
import { media, Pill, Progress, Rise, timestamp } from '../../../src/player/Media';
import { Original } from '../../../src/player/Original';
import { pickVideo, selectFile, type Selection } from '../../../src/player/pickVideo';
import { ProfileForm } from '../../../src/player/ProfileForm';
import { Screen } from '../../../src/player/Screen';
import { DropZone, UploadHero } from '../../../src/player/UploadHero';
import { useVideoStatus } from '../../../src/player/useVideoStatus';
import { VideoStatus } from '../../../src/player/VideoStatus';
import { color, fonts, space, ui } from '../../../src/theme';
import { clock, date } from '../../../src/utils/time';

function Preview({ selection, change, clear }: { selection: Selection; change: () => void; clear: () => void }) {
  const { metadata, bytes, uri, name } = selection;
  const [seconds, setSeconds] = useState(metadata.seconds);
  const complete = metadata.gps && metadata.captured;
  return <Rise>
    <View style={media.dark}>
      <Original uri={uri} onDuration={setSeconds} />
      <View style={ui.row}>
        <Film size={20} color={color.accent} />
        <View style={{ flex: 1 }}>
          <Label numberOfLines={1} style={{ fontFamily: fonts.medium }}>{name}</Label>
          <Label style={ui.small}>{seconds ? timestamp(seconds) : 'Duration unavailable'} · {bytes ?
            (bytes / 1048576).toFixed(1) + ' MB' : 'Size unavailable'}</Label>
        </View>
        <Button onPress={change} accessibilityLabel="Replace video"><Replace size={20} color={color.text} /></Button>
        <Button onPress={clear} accessibilityLabel="Remove video"><X size={21} color={color.text} /></Button>
      </View>
      <View style={[ui.line, { gap: space.md, paddingTop: space.lg }]}>
        <View style={ui.row}><CalendarDays size={18} color={color.secondary} /><Label>{metadata.captured ?? 'Capture time unavailable'}</Label></View>
        <View style={ui.row}><MapPin size={18} color={color.secondary} /><Label>{metadata.gps ?? 'GPS unavailable'}</Label></View>
        <View style={ui.row}>
          {complete ? <Check size={18} color={color.accent} /> : <CircleAlert size={18} color={color.food} />}
          <Label style={[ui.small, { flex: 1, lineHeight: 18 }]}>{complete ? 'Capture details found.' :
            'Some details couldn’t be read here. Use the original recording.'}
            {!USE_MOCKS && ' We’ll check the file and match the festival after upload.'}</Label>
        </View>
      </View>
    </View>
  </Rise>;
}

function Match({ video }: { video: Video }) {
  const match = useResource(useCallback(async () => {
    const [festival, shows] = await Promise.all([getFestival(), getPerformances()]);
    const show = shows.items.find(p => p.setlist.some(s => s.id === video.segments[0]?.songPlayId));
    const stage = festival.stages.find(s => s.id === show?.stageId);
    return [festival.name, stage?.name].filter(Boolean).join(' · ');
  }, [video]));
  return <>
    {match.data && <Label style={{ textAlign: 'center', color: color.accent }}>{match.data}</Label>}
    {video.capturedAt && <Label style={[ui.small, { textAlign: 'center' }]}>
      {date(video.capturedAt)} · {clock(video.capturedAt)}{video.location ? video.location.source === 'metadata' ? ' · GPS verified' : ' · Located by AprilTag' : ''}
    </Label>}
  </>;
}

function Success({ video, preview, reset }: { video?: Video; preview?: string; reset: () => void }) {
  function explore() {
    const first = video?.segments[0];
    const params = preview ? { preview } : first && video ?
      { songPlayId: first.songPlayId, videoId: video.id, start: String(first.songStartS) } : { original: video?.id };
    router.navigate({ pathname: '/replay', params });
  }
  return <Rise><View style={[ui.panel, { paddingVertical: space.xxl }]}>
    <View style={[ui.center, { gap: space.md }]}>
      <View style={[media.glow, media.round, { width: 60, height: 60 }]}><Check size={30} color={color.bg} /></View>
      <Label style={ui.title}>{video ? "You're part of it." : 'Demo video added'}</Label>
      <Label style={[media.sub, { textAlign: 'center' }]}>{video ? 'Your perspective is now part of the festival replay.' :
        'Your recording is ready to preview on this device.'}</Label>
      {video && <Match video={video} />}
    </View>
    <Pill label="Explore replay" icon={Play} onPress={explore} />
    {video && <VideoStatus video={video} />}
    <Pill secondary label="Add another video" icon={Plus} onPress={reset} />
  </View></Rise>;
}

function Processing({ initial, reset }: { initial: Video; reset: () => void }) {
  const { video, error, retry } = useVideoStatus(initial);
  if (video.status === 'accepted') return <Success video={video} reset={reset} />;
  return <View style={ui.panel}>
    {video.status === 'rejected' ? <VideoStatus video={video} /> : error ?
      <><Label accessibilityRole="alert">{error}</Label><Pill label="Check again" onPress={retry} /></> :
      <><Progress label="Processing your recording…" /><Label style={media.sub}>Checking the capture details and matching your angle to the music.</Label></>}
    <Pill secondary label="Add another video" icon={Plus} onPress={reset} />
  </View>;
}

export default function Upload() {
  const account = useAccount();
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  const focused = useIsFocused();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState<Video>();
  const [preview, setPreview] = useState<string>();
  const user = account?.user;
  const owner = useRef(user);
  useEffect(() => {
    if (uploaded && uploaded.id === account?.removedVideoId) setUploaded(undefined);
  }, [uploaded, account?.removedVideoId]);
  useEffect(() => () => {
    if (Platform.OS === 'web' && selection) URL.revokeObjectURL(selection.uri);
  }, [selection]);
  useEffect(() => {
    owner.current = user;
    if (!user) { setUploaded(undefined); setPreview(undefined); setSelection(null); setError(''); setBusy(false); }
  }, [user]);

  async function choose(file?: File) {
    setError('');
    try {
      const next = await (file ? selectFile(file) : pickVideo());
      if (next) setSelection(next);
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t open your video library.'); }
  }

  async function submit() {
    if (!selection || !user || busy) return;
    if (!hasAgreement(user)) return setReview(true);
    setBusy(true);
    setError('');
    try {
      if (USE_MOCKS) {
        const uri = Platform.OS === 'web' ? URL.createObjectURL(selection.file as File) : selection.uri;
        setPreview(addPreview(selection.name, uri, selection.metadata));
      } else {
        const result = await uploadVideo(selection.file, missionId);
        if (owner.current !== user) return;
        setUploaded(result);
      }
      setSelection(null);
    } catch (e) { if (owner.current === user) setError(e instanceof Error ? e.message : 'Upload failed. Please try again.'); }
    finally { if (owner.current === user) setBusy(false); }
  }

  function reset() { setSelection(null); setError(''); setUploaded(undefined); setPreview(undefined); }
  if (!account) return <Screen title="Upload"><ActivityIndicator color={color.accent} /></Screen>;
  return <Screen title="Upload" action={<Button onPress={() => router.navigate('/profile')}>
    <Label numberOfLines={1} style={{ maxWidth: 160, color: color.accent }}>{user ? '@' + user.username : 'Sign in'}</Label>
  </Button>}>
    {user && uploaded ? <Processing initial={uploaded} reset={reset} /> :
      user && preview && account.previews.some(p => p.id === preview) ? <Success preview={preview} reset={reset} /> :
      busy ? <View style={ui.panel}><Progress label="Uploading original video…" /><Label numberOfLines={1} style={ui.small}>{selection?.name}</Label></View> :
      <DropZone drop={choose}>
        {selection ? <>
          {focused && <Preview key={selection.uri} selection={selection} change={() => choose()} clear={reset} />}
          {user ? <Pill label="Add to festival replay" icon={ArrowUpFromLine} onPress={submit} /> :
            <><Label style={media.sub}>Sign in to add this recording.</Label><ProfileForm /></>}
        </> : <UploadHero choose={() => choose()} />}
      </DropZone>}
    {user && review && !hasAgreement(user) && <AgreementPrompt close={() => setReview(false)} />}
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    {USE_MOCKS && <Label style={[ui.small, { textAlign: 'center' }]}>Demo mode · Videos stay on this device until you reload or sign out.</Label>}
  </Screen>;
}
