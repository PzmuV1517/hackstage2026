import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { Settings2, Upload } from 'lucide-react-native';
import type { LibraryClip, LibraryVideo, Profile } from '../../../../contract/types';
import { getUserClips, getUserVideos, USE_MOCKS } from '../../../src/api';
import { Press } from '../../../src/components/AnimatedTabs';
import { StoreLink } from '../../../src/missions/store/StoreUI';
import { useAccount, type Preview } from '../../../src/player/account';
import { AccountSettings } from '../../../src/player/AccountSettings';
import { AgreementPrompt } from '../../../src/player/Agreement';
import { Pill } from '../../../src/player/Media';
import { Moments } from '../../../src/player/Moments';
import { ProfileCard } from '../../../src/player/ProfileCard';
import { ProfileForm, readResetToken, ResetPassword } from '../../../src/player/ProfileForm';
import { Screen } from '../../../src/player/Screen';
import { color, ui } from '../../../src/theme';

type Library = { videos: LibraryVideo[]; clips: LibraryClip[] };

function Hub({ user, previews }: { user: Profile; previews: Preview[] }) {
  const [sheet, show] = useState<'settings' | 'agreement'>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState('');
  const [library, setLibrary] = useState<Library | undefined>(USE_MOCKS ? { videos: [], clips: [] } : undefined);
  useEffect(() => {
    if (USE_MOCKS) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setError('');
    async function load() {
      try {
        const [videos, clips] = await Promise.all([getUserVideos(user.id), getUserClips(user.id)]);
        if (!active) return;
        setLibrary({ videos: videos.items, clips: clips.items });
        if (videos.items.some(v => v.status === 'processing') || clips.items.some(c => c.status === 'rendering')) {
          timer = setTimeout(load, 3000);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Couldn’t load your moments.');
      }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  }, [user.id, attempt]);

  const ready = library?.clips.filter(c => c.status === 'ready' && c.url);
  const editions = new Set([...(library?.videos ?? []), ...(ready ?? [])]
    .flatMap(({ festival }) => festival ? [festival.name + '|' + Date.parse(festival.startsAt)] : []));
  return <Screen title="Profile" action={<Press accessibilityLabel="Account settings" onPress={() => show('settings')}
    style={[ui.control, { backgroundColor: color.surface, borderColor: color.border, borderWidth: 1 }]}>
    <Settings2 color={color.text} size={21} />
  </Press>}>
    <ProfileCard user={user} counts={library && ready && !error ? [library.videos.length, ready.length, editions.size] : undefined} />
    <StoreLink />
    <Pill label="Upload a video" icon={Upload} onPress={() => router.push('/missions/submit')} />
    <Moments videos={USE_MOCKS ? previews : library?.videos} clips={ready} error={error}
      rendering={!!library?.clips.some(c => c.status === 'rendering')} refresh={() => retry(n => n + 1)} />
    {sheet === 'settings' && <AccountSettings user={user} close={() => show(undefined)} review={() => show('agreement')} />}
    {sheet === 'agreement' && <AgreementPrompt close={() => show('settings')} />}
  </Screen>;
}

export default function ProfilePage() {
  const account = useAccount();
  const fragment = useLocalSearchParams<{ '#': string }>()['#'];
  const [token, setToken] = useState(() => readResetToken(fragment));
  useEffect(() => {
    const action = readResetToken(fragment);
    if (action) {
      setToken(action);
      router.replace('/profile');
    }
  }, [fragment]);
  const focused = useIsFocused();
  if (!focused) return null;
  if (!account) return <Screen title="Profile"><ActivityIndicator color={color.accent} accessibilityLabel="Loading profile" /></Screen>;
  if (token) return <Screen title="Profile"><ResetPassword token={token} close={() => setToken(undefined)} /></Screen>;
  if (!account.user) return <Screen title="Profile"><ProfileForm /></Screen>;
  return <Hub key={account.user.id} user={account.user} previews={account.previews} />;
}
