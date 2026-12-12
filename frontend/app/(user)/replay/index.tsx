import { useCallback } from 'react';
import { View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, ChevronRight, Music2 } from 'lucide-react-native';
import { getMulticam, getPerformances, getVideo, USE_MOCKS } from '../../../src/api';
import { Button, Label, Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { useAccount } from '../../../src/player/account';
import { DemoVideos } from '../../../src/player/DemoVideos';
import { MulticamPlayer } from '../../../src/player/MulticamPlayer';
import { Original } from '../../../src/player/Original';
import { Screen } from '../../../src/player/Screen';
import { color, fonts, space, ui } from '../../../src/theme';
import { clock, date } from '../../../src/utils/time';

type Params = { songPlayId?: string; videoId?: string; start?: string; original?: string; preview?: string };

function OriginalReplay({ id }: { id: string }) {
  const result = useResource(useCallback(() => getVideo(id), [id]));
  if (!result.data) return <Pending {...result} />;
  return <Original uri={result.data.url} />;
}

function SongReplay({ songPlayId, videoId, start }: Params & { songPlayId: string }) {
  const result = useResource(useCallback(() => getMulticam(songPlayId), [songPlayId]));
  if (!result.data) return <Pending {...result} />;
  if (result.data.songPlay.id !== songPlayId || !result.data.cameras.length) {
    return <Label>No synced recordings for this song yet.</Label>;
  }
  return <MulticamPlayer data={result.data} videoId={videoId} start={Number(start)} />;
}

function Library() {
  const result = useResource(getPerformances);
  const account = useAccount();
  const previews = account?.previews ?? [];
  return <>
    {!!previews.length && <View style={{ gap: space.sm }}>
      <Label style={ui.heading}>Your videos</Label>
      <DemoVideos videos={previews} />
    </View>}
    <Label style={ui.heading}>{USE_MOCKS ? 'Multicam demo' : 'Festival setlists'}</Label>
    {!result.data ? <Pending {...result} /> : result.data.items.map(performance =>
      <View key={performance.id} style={[ui.panel, { gap: space.sm, padding: space.lg }]}>
        <View style={ui.between}>
          <Label style={{ flex: 1, fontFamily: fonts.medium }}>{performance.artist}</Label>
          <Label style={ui.small}>{date(performance.startsAt)}</Label>
        </View>
        {performance.setlist.map(song => <Button key={song.id} style={[ui.row, { minHeight: 54 }]}
          onPress={() => router.navigate({ pathname: '/replay', params: { songPlayId: song.id } })}>
          <Music2 size={18} color={color.accent} />
          <Label style={{ flex: 1 }}>{song.title}</Label>
          <Label style={[ui.small, ui.number]}>{clock(song.startsAt)}</Label>
          <ChevronRight size={18} color={color.secondary} />
        </Button>)}
      </View>)}
    {result.data?.items.length === 0 && <Label style={ui.small}>No performances available yet.</Label>}
  </>;
}

export default function Replay() {
  const params = useLocalSearchParams<Params>();
  const { preview, original, songPlayId } = params;
  const account = useAccount();
  const focused = useIsFocused();
  if (!focused) return null;
  if (!preview && !original && !songPlayId) return <Screen title="Replay"><Library /></Screen>;
  const local = account?.previews.find(video => video.id === preview);
  return <Screen title="Replay" action={<Button style={ui.row} onPress={() =>
    router.setParams({ preview: undefined, original: undefined, songPlayId: undefined, videoId: undefined, start: undefined })}>
    <ChevronLeft size={18} color={color.accent} /><Label style={{ color: color.accent }}>All videos</Label>
  </Button>}>
    {preview ? local ? <>
      <Original uri={local.uri} />
      <Label>{local.name}</Label>
    </> : <Label>This demo video is no longer available.</Label> :
      original ? <OriginalReplay id={original} /> :
      songPlayId && <SongReplay key={songPlayId} {...params} songPlayId={songPlayId} />}
  </Screen>;
}
