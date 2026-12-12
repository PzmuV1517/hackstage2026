import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import type { Clip, Profile, SignIn, SignUp } from '../../../contract/types';
import { authenticate, createClip, endSession, onSessionExpired, restoreSession } from '../api';

export type Preview = { id: string; uri: string; name: string };
type Account = {
  user: Profile | null;
  previews: Preview[];
  clips?: Record<string, Clip | 'submitting' | 'error'>;
};
let account: Account | undefined;
let restoring: Promise<void> | undefined;
const listeners = new Set<() => void>();

function publish(value: Account) {
  account = value;
  listeners.forEach(listener => listener());
}

onSessionExpired(() => {
  if (account?.user) publish({ user: null, previews: [] });
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function restore() {
  let user: Profile | null = null;
  try {
    user = await restoreSession();
  } catch {
    // Never trust a cached username if the session can't be verified.
  }
  if (!account) publish({ user, previews: [] });
}

export function useAccount() {
  const snapshot = useSyncExternalStore(subscribe, () => account, () => undefined);
  useEffect(() => { if (!account) restoring ??= restore(); }, []);
  return snapshot;
}

export async function openProfile(credentials: SignUp | SignIn) {
  const user = await authenticate(credentials);
  publish({ user, previews: [] });
}

export async function signOut() {
  await endSession();
  if (Platform.OS === 'web') {
    account?.previews.forEach(video => URL.revokeObjectURL(video.uri));
  }
  publish({ user: null, previews: [] });
}

// Mock requests return static fixtures. Keep selected originals local to this session.
export function addPreview(name: string, uri: string) {
  const video = { id: String(Date.now()), name, uri };
  if (account?.user) publish({ ...account, previews: [video, ...account.previews] });
  return video.id;
}

// Keep each render with the active profile when the user leaves Replay.
export function saveClip(songPlayId: string, clip: Clip | 'submitting' | 'error') {
  if (account?.user) publish({ ...account, clips: { ...account.clips, [songPlayId]: clip } });
}

export async function startClip(songPlayId: string) {
  const user = account?.user;
  const previous = account?.clips?.[songPlayId];
  if (!user || previous === 'submitting' || (typeof previous === 'object' && previous.status === 'rendering')) return;
  saveClip(songPlayId, 'submitting');
  try {
    const clip = await createClip(songPlayId);
    if (account?.user === user) saveClip(songPlayId, clip);
  } catch {
    if (account?.user === user) saveClip(songPlayId, 'error');
  }
}
