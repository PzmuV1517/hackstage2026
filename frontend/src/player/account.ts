import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import type { Clip, ClipEdit, Profile, SignIn, SignUp } from '../../../contract/types';
import { setAuthenticated, acceptAgreement, authenticate, clearNativeSession, createClip, endSession, onSessionExpired, restoreSession } from '../api';
import type { Recording } from './recording';

export type Preview = { id: string; uri: string; name: string; seconds?: number; captured?: string };
export function hasAgreement(user: Profile) {
  return user.agreement?.accepted === true && user.agreement.version === user.currentAgreementVersion;
}
type Account = {
  user: Profile | null;
  previews: Preview[];
  removedVideoId?: string;
  clips?: Record<string, Clip | 'submitting' | 'error'>;
};
let account: Account | undefined;
let restoring: Promise<void> | undefined;
const listeners = new Set<() => void>();

function publish(value: Account) {
  setAuthenticated(!!value.user);
  account = value;
  listeners.forEach(listener => listener());
}

onSessionExpired(() => {
  if (account?.user) void forgetSession();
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

export async function openProfile(credentials: SignIn | SignUp) {
  const user = await authenticate(credentials);
  publish({ user, previews: [] });
}

export function updateProfile(user: Profile) {
  if (account?.user?.id === user.id) publish({ ...account, user });
}

export async function agree(version: string) {
  const current = account?.user;
  if (!current) throw new Error('Please sign in again.');
  const user = await acceptAgreement({ accepted: true, version });
  if (!user || !account || account.user !== current || current.id !== user.id || !hasAgreement(user)) {
    throw new Error('Couldn’t confirm acceptance. Please sign in again.');
  }
  publish({ ...account, user });
}

export async function signOut(all = false) {
  await endSession(all);
  await forgetSession();
}

export async function forgetSession() {
  if (Platform.OS === 'web') {
    account?.previews.forEach(video => URL.revokeObjectURL(video.uri));
  }
  publish({ user: null, previews: [] });
  await clearNativeSession();
}

// Mock requests return static fixtures. Keep selected originals local to this session.
export function addPreview(name: string, uri: string, { seconds, captured }: Recording) {
  const video = { id: String(Date.now()), name, uri, seconds, captured };
  if (account?.user) publish({ ...account, previews: [video, ...account.previews] });
  return video.id;
}

export function forgetMedia(id: string, clip: boolean) {
  if (!account?.user) return;
  const preview = account.previews.find(p => p.id === id);
  if (preview && Platform.OS === 'web') URL.revokeObjectURL(preview.uri);
  const clips = Object.fromEntries(Object.entries(account.clips ?? {}).filter(([, clip]) =>
    typeof clip === 'string' || clip.id !== id));
  publish({ ...account, removedVideoId: clip ? account.removedVideoId : id, clips, previews: account.previews.filter(p => p.id !== id) });
}

// Keep each render with the active profile when the user leaves Replay.
export function saveClip(songPlayId: string, clip: Clip | 'submitting' | 'error') {
  if (account?.user) publish({ ...account, clips: { ...account.clips, [songPlayId]: clip } });
}

export async function startClip(songPlayId: string, key = songPlayId, edit?: ClipEdit) {
  const user = account?.user;
  const previous = account?.clips?.[key];
  if (!user || previous === 'submitting' || (typeof previous === 'object' && previous.status === 'rendering')) return;
  saveClip(key, 'submitting');
  try {
    const clip = await createClip(songPlayId, edit);
    if (account?.user === user) saveClip(key, clip);
  } catch {
    if (account?.user === user) saveClip(key, 'error');
  }
}
