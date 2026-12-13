import { useEffect, useRef, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { router, useNavigation } from 'expo-router';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ArrowLeftRight, Check, Film, Upload, Video as Camera } from 'lucide-react-native';
import type { Video, VideoCategory } from '../../../contract/types';
import { getUserVideos, submitRecording, claimChallenge, uploadVideo, USE_MOCKS } from '../api';
import { Press } from '../components/AnimatedTabs';
import { Label } from '../components/UI';
import { Requirements } from './MissionDetails';
import type { useObjective } from './MissionProvider';
import { DemoNote, LinkRow, Notice } from './Shared';
import { canSubmit, message, paramsFor } from './model';
import { styles } from './styles';
import { addPreview, hasAgreement, useAccount } from '../player/account';
import { AgreementPrompt } from '../player/Agreement';
import { Pill, Progress, Rise, timestamp } from '../player/Media';
import { UploadHero, CategoryPicker } from '../player/UploadHero';
import { Sheet } from '../player/Sheet';
import { pickVideo, selectFile, type Selection } from '../player/pickVideo';
import { ProfileForm } from '../player/ProfileForm';
import { VideoStatus } from '../player/VideoStatus';
import { color, fonts, ui } from '../theme';

const demoClips = (process.env.EXPO_PUBLIC_DEMO_CLIP_CHALLENGES ?? '').split(',').filter(Boolean);

function Preview({ clip, replace, busy }: { clip: Selection; replace: () => void; busy: boolean }) {
  const player = useVideoPlayer(clip.uri);
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const loaded = useEvent(player, 'sourceLoad');
  const duration = clip.metadata.seconds || loaded?.duration || player.duration;
  const size = loaded?.availableVideoTracks[0]?.size;
  return <Rise>
    <View style={[ui.row, { gap: 16 }]}>
      <View style={[styles.surface, { width: '43%', aspectRatio: 9 / 16, maxWidth: 167 }]}>
        <VideoView style={{ width: '100%', height: '100%' }} player={player} nativeControls playsInline
          contentFit="contain" fullscreenOptions={{ enable: true }} />
      </View>
      <View style={{ flex: 1, gap: 11 }}>
        <View style={ui.row}><Film size={16} color={color.vip} /><Label style={{ fontFamily: fonts.medium }}>Your video</Label></View>
        <Label style={styles.body} numberOfLines={3}>{clip.name}</Label>
        <Label style={styles.small}>{[
          duration > 0 && Number.isFinite(duration) && timestamp(duration),
          size && size.width + ' × ' + size.height,
          clip.bytes && (clip.bytes / (1024 * 1024)).toFixed(2) + ' MB',
        ].filter(Boolean).join(' · ')}</Label>
        <Press accessibilityLabel="Replace video" onPress={replace} disabled={busy}
          style={[ui.control, ui.row, { backgroundColor: '#242226', borderColor: '#57525c', borderWidth: 1, paddingHorizontal: 8 }]}>
          <ArrowLeftRight color={color.text} size={16} />
          <Label style={{ fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 }}>Replace video</Label>
        </Press>
        {status === 'error' && <Label accessibilityRole="alert" style={styles.small}>This device couldn’t preview the file.</Label>}
      </View>
    </View>
  </Rise>;
}

export function UploadForm({ mission }: { mission?: ReturnType<typeof useObjective> }) {
  const item = mission?.item;
  const user = useAccount()?.user;
  const [login, showLogin] = useState(false);
  const [category, setCategory] = useState<VideoCategory>();
  const challenge = item?.kind === 'tiktok' ? item.challenge : undefined;
  const location = item?.kind === 'location' ? item.site : undefined;
  const preloaded = challenge && !USE_MOCKS && demoClips.includes(challenge.id);
  const [clip, setClip] = useState<Selection | null>(null);
  const [busy, setBusy] = useState<'picking' | 'submitting'>();
  const [issue, setIssue] = useState('');
  const [agreement, showAgreement] = useState(false);
  const [video, setVideo] = useState<Video>();
  const [owned, setOwned] = useState<Video[]>();
  async function submitExisting(id?: string) {
    if (!location || !user || busy) return;
    setIssue('');
    setBusy('submitting');
    try {
      if (!id) {
        const library = await getUserVideos(user.id);
        setOwned(library.items.filter(v => v.status === 'accepted' && !v.missionId));
      } else {
        setVideo(await submitRecording(id, location.mission.id));
        mission?.reload();
      }
    } catch (e) { setIssue(message(e)); }
    finally { setBusy(undefined); }
  }
  const [saved, setSaved] = useState(false);
  const navigation = useNavigation();
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => () => {
    if (clip && Platform.OS === 'web') URL.revokeObjectURL(clip.uri);
  }, [clip]);

  function clear() {
    setClip(null);
    setCategory(undefined);
    setIssue('');
    setVideo(undefined);
    setSaved(false);
  }

  async function choose(file?: File) {
    if (busy) return;
    setIssue('');
    if (!user && !mission) { showLogin(true); return; }
    setBusy('picking');
    try {
      const result = await (file ? selectFile(file) : pickVideo());
      if (result && mounted.current) { setClip(result); setCategory(undefined); }
      else if (result && Platform.OS === 'web') URL.revokeObjectURL(result.uri);
    } catch (e) { setIssue(message(e)); }
    finally { setBusy(undefined); }
  }

  async function submit() {
    if (busy || (!clip && !preloaded)) return;
    if (user && !hasAgreement(user)) { showAgreement(true); return; }
    setIssue('');
    setBusy('submitting');
    try {
      if (challenge) {
        if (!canSubmit(challenge.claim) || (!mission?.list?.tiktok.connected && !clip)) return;
        const result = await claimChallenge(challenge.id, clip?.file);
        mission?.update(result);
        if (mounted.current && navigation.isFocused()) router.replace({ pathname: '/missions/verification', params: { challengeId: challenge.id } });
      } else if (clip && user) {
        if (USE_MOCKS) {
          const uri = Platform.OS === 'web' ? URL.createObjectURL(clip.file as File) : clip.uri;
          addPreview(clip.name, uri, clip.metadata);
          setSaved(true);
        } else {
          setVideo(await uploadVideo(clip.file, location?.mission.id, category));
          mission?.reload();
        }
        setClip(null);
      }
    } catch (e) {
      setIssue(message(e));
      if (challenge) void mission?.refresh();
    } finally { setBusy(undefined); }
  }

  if (!mission) return <>
    <UploadHero username={user?.username} choose={() => choose()} drop={choose} signIn={() => showLogin(true)}
      clip={clip} category={category} select={setCategory} clear={clear} submit={submit}
      busy={busy} issue={issue} video={video} saved={saved} />
    {login && !user && <Sheet title="Sign in to upload" close={() => showLogin(false)}><ProfileForm /></Sheet>}
    {agreement && <AgreementPrompt close={() => showAgreement(false)} />}
  </>;

  if (video) return <View style={styles.panel}>
    <Label style={styles.section}>Video submitted</Label>
    <VideoStatus video={video} />
    {item ? <LinkRow label="Back to Missions" onPress={() => router.dismissTo('/missions')} /> :
      <LinkRow label="Back to profile" onPress={() => router.navigate('/profile')} />}
  </View>;
  if (saved) return <View style={styles.panel}>
    <Check size={26} color={color.accent} />
    <Label style={styles.section}>Preview saved to your profile</Label>
    <DemoNote>Only available in this session. No video was uploaded.</DemoNote>
    <LinkRow label="View profile" onPress={() => router.navigate('/profile')} />
  </View>;
  if (item && challenge && !canSubmit(challenge.claim)) {
    const params = paramsFor(item);
    return <LinkRow label={challenge.claim ? 'View verification' : 'View mission'}
      onPress={() => router.replace({ pathname: challenge.claim ? '/missions/verification' : '/missions/detail', params })} />;
  }
  const viaTikTok = !!mission?.list?.tiktok.connected;  // without TikTok the video itself is checked
  if (location && location.status !== 'Available') return <Notice>{location.mission.completed
    ? 'You’ve already completed this mission.' : 'This mission is outside its recording window.'}</Notice>;
  if (!challenge && !user && !USE_MOCKS) return <ProfileForm />;
  const submitting = busy === 'submitting';
  const action = challenge ? 'Submit for verification' : USE_MOCKS ? 'Save preview' : 'Upload video';
  return <>
    {item && <View style={ui.row}>
      <Image source={item.image} style={{ width: 65, height: 54, borderRadius: 12 }} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label style={[styles.tag, { color: color.vip }]}>{challenge ? 'TIKTOK' : 'ON SITE'} · {item.status.toUpperCase()}</Label>
        <Label style={{ fontFamily: fonts.heading, fontSize: 17, lineHeight: 20 }}>{item.title}</Label>
      </View>
    </View>}
    {location?.mission.instructions && !clip && <>
      {!owned ? <LinkRow label="Use an approved upload instead" onPress={() => submitExisting()} /> :
        owned.length ? owned.map(v => <Press key={v.id} disabled={!!busy} onPress={() => submitExisting(v.id)} style={ui.row}>
          {v.thumbnailUrl && <Image source={{ uri: v.thumbnailUrl }} style={{ width: 52, height: 45 }} />}
          <Label style={styles.small}>Submit {v.capturedAt ? new Date(v.capturedAt).toLocaleString() : v.id}</Label>
        </Press>) : <Label style={styles.small}>No unassigned approved uploads yet.</Label>}
    </>}
    {!!challenge?.claim?.reason && <Notice>{challenge.claim.reason}</Notice>}
    {clip ? <Preview key={clip.uri} clip={clip} replace={() => choose()} busy={!!busy} /> :
      <Press accessibilityLabel="Choose video" disabled={!!busy} onPress={() => choose()}
        style={[styles.panel, { minHeight: 209, borderStyle: 'dashed', borderColor: '#836299', backgroundColor: '#19131f', gap: 9 }]}>
        <View style={[styles.circle, { width: 50, height: 50, borderRadius: 25, backgroundColor: '#3e234f' }]}>
          <Camera size={24} color={color.vip} />
        </View>
        <Label style={styles.section}>{busy === 'picking' ? 'Opening library…' : 'Choose video'}</Label>
        <Label style={[styles.body, { textAlign: 'center' }]}>{!challenge ? 'Select an original recording from your library.' :
          viaTikTok ? 'Select the video you posted on TikTok. Not posted? We check this video directly.' : 'Select a video of you doing the mission. We check it here, no TikTok needed.'}</Label>
      </Press>}
    {clip && location && <CategoryPicker value={category} select={setCategory} disabled={!!busy} />}
    {item && <View style={styles.panel}><Requirements item={item} short /></View>}
    {preloaded && !clip && <Label style={styles.body}>Demo clip available on the server. Choose a video to use your own, or submit the preloaded clip.</Label>}
    <DemoNote>{challenge ? 'The file stays on this device. Review is a preview and awards no credits.' :
      'Your preview stays on this device. No uploads or progress changes.'}</DemoNote>
    {!!issue && <Notice>{issue}</Notice>}
    {submitting ? <Progress label={challenge ? 'Sending original for verification…' : 'Uploading video…'} /> :
      !challenge && !user ? <LinkRow label="Sign in to save a preview" onPress={() => router.navigate('/profile')} /> :
        <Pill label={action} icon={Upload} disabled={!!busy || (!clip && !(preloaded && viaTikTok))} onPress={submit} />}
    {challenge && !viaTikTok && <LinkRow label="Post it on TikTok instead (views earn bonus points)" onPress={() =>
      router.push({ pathname: '/missions/tiktok', params: { challengeId: challenge.id } })} />}
    {agreement && <AgreementPrompt close={() => showAgreement(false)} />}
  </>;
}
