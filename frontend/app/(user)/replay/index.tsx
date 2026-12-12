import { useCallback, useRef, type ComponentRef } from 'react';
import type { ScrollView } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { getMulticam, getVideo } from '../../../src/api';
import { Button, Label, Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { useAccount } from '../../../src/player/account';
import { ReplayLibrary } from '../../../src/player/ReplayLibrary';
import { MulticamPlayer } from '../../../src/player/MulticamPlayer';
import { Original } from '../../../src/player/Original';
import { Screen } from '../../../src/player/Screen';
import { color, ui } from '../../../src/theme';

type Params = { songPlayId?: string; videoId?: string; start?: string; original?: string; preview?: string };

function OriginalReplay({ id }: { id: string }) {
  const result = useResource(useCallback(() => getVideo(id), [id]));
  if (!result.data) return <Pending {...result} />;
  return <Original uri={result.data.url} />;
}

function SongReplay({ songPlayId, videoId, start, top }: Params & { songPlayId: string; top: () => void }) {
  const result = useResource(useCallback(() => getMulticam(songPlayId), [songPlayId]));
  if (!result.data) return <Pending {...result} />;
  if (result.data.songPlay.id !== songPlayId || !result.data.cameras.length) {
    return <Label>No synced recordings for this song yet.</Label>;
  }
  return <MulticamPlayer data={result.data} videoId={videoId} start={Number(start)} top={top} />;
}

export default function Replay() {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const params = useLocalSearchParams<Params>();
  const { preview, original, songPlayId } = params;
  const account = useAccount();
  const focused = useIsFocused();
  if (!focused && !songPlayId) return null;
  if (!preview && !original && !songPlayId) return <Screen key="library" title="Replay"><ReplayLibrary /></Screen>;
  const local = account?.previews.find(video => video.id === preview);
  return <Screen scrollRef={scroll} key={songPlayId ?? preview ?? original} title="Replay" action={<Button style={ui.row} onPress={() =>
    router.setParams({ preview: undefined, original: undefined, songPlayId: undefined, videoId: undefined, start: undefined })}>
    <ChevronLeft size={18} color={color.accent} /><Label style={{ color: color.accent }}>All videos</Label>
  </Button>}>
    {preview ? local ? <>
      <Original uri={local.uri} />
      <Label>{local.name}</Label>
    </> : <Label>This demo video is no longer available.</Label> :
      original ? <OriginalReplay id={original} /> :
      songPlayId && <SongReplay key={songPlayId} {...params} songPlayId={songPlayId}
        top={() => scroll.current?.scrollTo({ y: 0, animated: false })} />}
  </Screen>;
}
