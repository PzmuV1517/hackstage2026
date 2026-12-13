import { useEffect, useRef, useState, type ReactNode, type ComponentRef } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import {
  ArrowLeftRight, Camera, Check, ChevronRight, Clock3, Ellipsis, Film, MapPin, MicVocal,
  Pause, Play, Plus, Sparkle, Sparkles, Tent, Trash2, Upload, UsersRound,
} from 'lucide-react-native';
import { videoCategories, type Video, type VideoCategory } from '../../../contract/types';
import { USE_MOCKS } from '../api';
import { Press, spring } from '../components/AnimatedTabs';
import { Button, Label, Wordmark } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { media, Pill, Progress, timestamp } from './Media';
import type { Selection } from './pickVideo';
import { VideoStatus } from './VideoStatus';

const stage = require('./assets/upload-stage.webp');
const sideStage = require('./assets/upload-side.webp');
const texture = require('./assets/upload-texture.webp');

function Frame({ side, open }: { side: number; open: boolean }) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 1 : 0);
  useEffect(() => { t.value = reduced ? 1 : withSpring(open ? 1.09 : 1, spring); }, [open, reduced]);
  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: side * 44 * t.value }, { translateY: side ? 4 : -6 * t.value },
      { rotate: (side * 12 * t.value) + 'deg' }, { scale: (side ? 0.86 : 1) * (0.9 + t.value * 0.1) }],
  }));
  return <Animated.View style={[styles.frame, !side && { borderColor: '#8fa448' }, motion]}>
    <Image source={side ? sideStage : stage} style={[styles.cover, side !== 0 && { opacity: 0.69 }]} />
  </Animated.View>;
}

export function DropZone({ children, drop }: { children: ReactNode; drop?: (file: File) => void }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!drop || Platform.OS !== 'web' || !ref.current) return;
    const node = ref.current as unknown as HTMLElement;
    function over(e: DragEvent) {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setActive(true);
    }
    function leave(e: DragEvent) {
      if (!node.contains(e.relatedTarget as Node | null)) setActive(false);
    }
    function receive(e: DragEvent) {
      e.preventDefault();
      setActive(false);
      const file = e.dataTransfer?.files[0];
      if (file) drop?.(file);
    }
    node.addEventListener('dragover', over);
    node.addEventListener('dragleave', leave);
    node.addEventListener('drop', receive);
    return () => {
      node.removeEventListener('dragover', over);
      node.removeEventListener('dragleave', leave);
      node.removeEventListener('drop', receive);
    };
  }, [drop]);
  return <View ref={ref} style={{ gap: space.lg }}>
    {children}
    {active && <View pointerEvents="none" style={[StyleSheet.absoluteFill, ui.center, styles.drag]}>
      <Plus size={32} color={color.accent} /><Label style={ui.heading}>Drop your video</Label>
    </View>}
  </View>;
}

const icons = {
  artist_performance: MicVocal, crowd_energy: UsersRound, festival_experience: Tent,
  special_moments: Sparkles, personal_pov: Camera, other: Ellipsis,
};

type Categories = { select: (next?: VideoCategory) => void; value?: VideoCategory; disabled: boolean };

export function CategoryPicker({ value, select, disabled }: Categories) {
  return <View style={{ gap: space.md }}>
    <View style={ui.between}>
      <Label style={styles.strong}>Category</Label>
      <Label style={ui.small}>Optional</Label>
    </View>
    <View style={[ui.row, { flexWrap: 'wrap', alignItems: 'stretch' }]}>
      {(Object.keys(videoCategories) as VideoCategory[]).map(key => {
        const Icon = icons[key];
        const selected = value === key;
        const tint = selected ? color.bg : color.text;
        return <Press key={key} accessibilityLabel={videoCategories[key]} aria-pressed={selected} accessibilityState={{ selected, disabled }}
          disabled={disabled} onPress={() => select(selected ? undefined : key)}
          style={[ui.row, styles.chip, selected && { backgroundColor: color.accent, borderColor: color.accent }]}>
          <Icon color={tint} size={15} />
          <Label style={{ color: tint, fontFamily: fonts.medium, fontSize: 12, flexShrink: 1 }}>{videoCategories[key]}</Label>
        </Press>;
      })}
    </View>
  </View>;
}

type UploadProps = {
  username?: string; clip: Selection | null; choose: () => void; drop: (file: File) => void;
  category?: VideoCategory; select: Categories['select']; submit: () => void; clear: () => void;
  busy?: 'picking' | 'submitting'; issue: string; signIn: () => void; video?: Video; saved: boolean;
};

function RecordingPreview({ clip, choose, clear, busy }: Pick<UploadProps, 'choose' | 'clear' | 'busy'> & { clip: Selection }) {
  const { width } = useWindowDimensions();
  const player = useVideoPlayer(clip.uri);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  const loaded = useEvent(player, 'sourceLoad');
  const duration = clip.metadata.seconds || loaded?.duration || player.duration;
  const focused = useIsFocused();
  const started = useRef(false);
  useEffect(() => { if (!focused || busy) player.pause(); }, [focused, busy, player]);
  // Show a frame past the opening fade without skipping the start on playback.
  useEffect(() => {
    if (status === 'readyToPlay' && !started.current && duration > 0) player.currentTime = Math.min(1, duration / 2);
  }, [status, duration, player]);

  function toggle() {
    if (player.playing) return player.pause();
    if (!started.current) player.currentTime = 0;
    started.current = true;
    player.play();
  }

  return <View style={[ui.row, { gap: space.lg }]}>
    <View style={styles.preview}>
      <VideoView style={styles.cover} player={player} contentFit={isPlaying ? 'contain' : 'cover'}
        nativeControls={false} playsInline />
      {status !== 'error' && <Button accessibilityLabel={isPlaying ? 'Pause preview' : 'Play preview'}
        disabled={!!busy} onPress={toggle} style={StyleSheet.absoluteFill}>
        <View style={[ui.center, styles.play]}>
          {isPlaying ? <Pause color="white" size={18} /> : <Play color="white" fill="white" size={16} />}
        </View>
      </Button>}
    </View>
    <View style={{ flex: 1, gap: 5 }}>
      <Label style={[styles.strong, width < 390 && { fontSize: 14 }]} numberOfLines={1} ellipsizeMode="middle">
        {clip.name}
      </Label>
      <Label style={[ui.small, ui.number]}>{[
        duration > 0 && Number.isFinite(duration) && timestamp(duration),
        clip.bytes && (clip.bytes / (1024 * 1024)).toFixed(1) + ' MB',
      ].filter(Boolean).join(' · ')}</Label>
      {status === 'error' && <Label accessibilityRole="alert" style={ui.small}>Preview unavailable on this device.</Label>}
      <View style={[ui.row, { gap: 2 }]}>
        <Button accessibilityLabel="Replace video" onPress={choose} disabled={!!busy} style={ui.row}>
          <ArrowLeftRight color={color.accent} size={16} />
          <Label style={[ui.small, { color: color.accent, fontFamily: fonts.medium }]}>Replace</Label>
        </Button>
        <Button accessibilityLabel="Remove video" onPress={clear} disabled={!!busy}>
          <Trash2 color={color.secondary} size={17} />
        </Button>
      </View>
    </View>
  </View>;
}

function Action({ selected, busy, onPress }: { selected?: boolean; busy?: boolean; onPress: () => void }) {
  const Icon = selected ? Upload : Film;
  const title = selected ? USE_MOCKS ? 'Save preview' : 'Upload Video' : busy ? 'Opening library…' : 'Choose a video';
  return <Press accessibilityLabel={title} accessibilityState={{ disabled: !!busy }} disabled={busy} onPress={onPress}
    style={[ui.row, styles.action, busy && { opacity: 0.65 }]}>
    <Icon color={color.bg} size={18} strokeWidth={2.25} />
    <Label style={styles.actionLabel}>{title}</Label>
    {!selected && <ChevronRight color={color.bg} size={17} strokeWidth={2.3} />}
  </Press>;
}

function Empty({ choose, busy }: Pick<UploadProps, 'choose' | 'busy'>) {
  const { width, height } = useWindowDimensions();
  const large = width >= 720 && height >= 820;
  const [hover, setHover] = useState(false);
  return <View style={styles.outer}>
    <View style={[styles.dashed, large && { paddingVertical: 36 }]}>
      <Image source={texture} style={[styles.cover, { opacity: 0.48 }]} resizeMode="cover" />
      <Button accessibilityLabel="Choose a video from your library" disabled={!!busy} onPress={choose}
        onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
        style={{ width: '100%', height: large ? 154 : 124 }}>
        <View style={[ui.center, { transform: [{ scale: large ? 1.3 : width < 360 ? 0.85 : 1 }] }]}>
          {[-1, 1, 0].map(side => <Frame key={side} side={side} open={hover} />)}
          <View style={[ui.center, styles.upload]}><Upload color={color.bg} size={22} strokeWidth={2.2} /></View>
        </View>
      </Button>
      <View style={[ui.center, { gap: 8, width: '100%' }]}>
        <Label style={[styles.headline, large && { fontSize: 30, lineHeight: 36 }]}>Add your angle<Label
          style={[styles.headline, large && { fontSize: 30, lineHeight: 36 }, { color: color.accent }]}>.</Label></Label>
        <Label style={[styles.description, large && { fontSize: 15, lineHeight: 22 }]}>
          One festival. Thousands of perspectives.{'\n'}Share the moment you captured.
        </Label>
      </View>
      <Action onPress={choose} busy={!!busy} />
    </View>
  </View>;
}

const tips = [
  { Icon: MapPin, title: 'Your location', detail: 'Keep the original GPS data.' },
  { Icon: Clock3, title: 'Perfect timing', detail: 'Keep the capture time.' },
];

export function UploadHero(props: UploadProps) {
  const { username, choose, drop, signIn, clip, category, select, clear, submit, busy, issue, video, saved } = props;
  const complete = video || saved;
  const { width } = useWindowDimensions();
  return <ScrollView style={ui.fill} contentContainerStyle={[styles.page, width < 390 && { paddingHorizontal: 15 }]}
    keyboardShouldPersistTaps="handled">
    <Wordmark textOnly compact />
    <View style={[ui.between, { marginTop: 10, marginBottom: 5 }]}>
      <Label accessibilityRole="header" style={[ui.title, { fontSize: 30, letterSpacing: -1.6 }]}>Upload</Label>
      <Button onPress={username ? () => router.navigate('/profile') : signIn} style={{ maxWidth: '54%' }}>
        <Label numberOfLines={1} style={{ fontSize: 13, fontFamily: fonts.medium, color: color.accent }}>
          {username ? '@' + username : 'Sign in'}
        </Label>
      </Button>
    </View>
    {complete ? <View style={ui.panel}>
      <View style={ui.row}><Check color={color.accent} size={21} />
        <Label style={ui.heading}>{saved ? 'Preview saved' : 'Video submitted'}</Label></View>
      {!!category && <Label style={media.sub}>{videoCategories[category]}</Label>}
      {video && <VideoStatus key={video.id} video={video} />}
      {saved && <Label style={ui.small}>Available in this session only. No video was uploaded.</Label>}
      <Pill label="Choose another video" icon={Film} onPress={clear} />
      <Button onPress={() => router.navigate('/profile')}><Label>View profile</Label></Button>
    </View> : <DropZone drop={!busy ? drop : undefined}>
      {clip ? <View style={[ui.panel, styles.selected]}>
        <RecordingPreview key={clip.uri} clip={clip} choose={choose} clear={clear} busy={busy} />
        <View style={ui.line} />
        <CategoryPicker value={category} select={select} disabled={!!busy} />
        {USE_MOCKS && <Label style={ui.small}>Preview only. This file stays on your device.</Label>}
        {!!issue && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{issue}</Label>}
        {busy === 'submitting' ? <Progress label="Uploading video…" /> : <Action selected onPress={submit} busy={!!busy} />}
      </View> : <Empty choose={choose} busy={busy} />}
      {!clip && !!issue && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{issue}</Label>}
    </DropZone>}
    <View style={[ui.row, { alignItems: 'stretch', gap: 10 }]}>
      {tips.map(({ Icon, title, detail }) => <View key={title} style={styles.tip}>
        <View style={[ui.center, styles.tipIcon]}><Icon size={16} color={color.accent} /></View>
        <Label style={styles.tipTitle}>{title}</Label>
        <Label style={styles.tipDetail}>{detail}</Label>
      </View>)}
    </View>
    <View style={[ui.row, { gap: 10, paddingVertical: 4 }]}>
      <Sparkle color={color.accent} size={19} />
      <Label style={{ color: color.secondary, fontSize: 12, flexShrink: 1 }}>Every angle makes the festival replay better.</Label>
    </View>
    <View style={ui.line} />
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 650, padding: 21, paddingTop: 15, alignSelf: 'center', gap: 12, paddingBottom: 30 },
  outer: { ...ui.panel, padding: 14, borderColor: '#303030' },
  dashed: { alignItems: 'center', paddingHorizontal: 12, paddingVertical: 24, gap: 17, overflow: 'hidden',
    borderStyle: 'dashed', borderWidth: 1, borderColor: '#66674d', borderRadius: 16 },
  cover: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  frame: { position: 'absolute', width: 146, height: 102, borderWidth: 1, borderColor: '#ffffff4a',
    borderRadius: 11, backgroundColor: color.bg, overflow: 'hidden', boxShadow: '0px 9px 16px #000000aa' },
  upload: { position: 'absolute', transform: [{ translateY: 7 }], width: 45, height: 45, borderRadius: 24,
    borderWidth: 3, backgroundColor: color.accent, borderColor: '#121506', boxShadow: '0px 4px 18px #96bb3226' },
  headline: { color: color.text, fontSize: 24, letterSpacing: -1.2, lineHeight: 29, fontFamily: fonts.heading },
  description: { color: '#aaaaaa', fontFamily: fonts.body, fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  action: { backgroundColor: color.accent, gap: 10, width: '100%', maxWidth: 420, minHeight: 48, borderRadius: radius.pill, alignSelf: 'center' },
  actionLabel: { color: color.bg, fontFamily: fonts.heading, fontSize: 15, letterSpacing: -0.3 },
  selected: { padding: 17, gap: 19, borderColor: '#343434' },
  preview: { ...ui.center, width: '35%', maxWidth: 132, aspectRatio: 0.87, borderRadius: 14, backgroundColor: color.bg, overflow: 'hidden' },
  play: { width: 40, height: 40, borderRadius: 24, backgroundColor: '#0b0b0b99', borderWidth: 1, borderColor: color.rim },
  strong: { fontFamily: fonts.medium, fontSize: 16, letterSpacing: -0.4 },
  chip: { flexGrow: 1, flexBasis: '46%', minHeight: 42, borderRadius: 22, justifyContent: 'flex-start', paddingHorizontal: 10,
    backgroundColor: '#202020', borderWidth: 1, borderColor: '#353535', gap: 6 },
  tip: { ...ui.panel, flex: 1, padding: 12, paddingBottom: 15, borderColor: '#303030', gap: 5 },
  tipIcon: { backgroundColor: '#222618', borderRadius: 9, width: 31, height: 31, marginBottom: 5 },
  tipTitle: { fontFamily: fonts.medium, fontSize: 13, letterSpacing: -0.25 },
  tipDetail: { color: color.secondary, fontSize: 11.5, lineHeight: 16 },
  drag: { backgroundColor: '#101216f5', borderWidth: 2, borderRadius: radius.lg, borderColor: color.accent, gap: space.md },
});
