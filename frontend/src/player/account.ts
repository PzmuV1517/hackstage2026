import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Clip, User } from '../../../contract/types';
import { createClip, createUser, USE_MOCKS } from '../api';

const key = USE_MOCKS ? 'crowdly.demo.profile' : 'crowdly.profile.' + process.env.EXPO_PUBLIC_API_URL;

export type Preview = { id: string; uri: string; name: string };
type Account = {
  user: User | null;
  previews: Preview[];
  clips?: Record<string, Clip | 'submitting' | 'error'>;
};
let account: Account | undefined;
const listeners = new Set<() => void>();

function publish(value: Account) {
  account = value;
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function restore() {
  let user: User | null = null;
  try {
    const saved = await AsyncStorage.getItem(key);
    if (saved) user = JSON.parse(saved);
  } catch {
    // A missing or unreadable local profile can be reopened by username.
  }
  if (!account) publish({ user, previews: [] });
}

export function useAccount() {
  const snapshot = useSyncExternalStore(subscribe, () => account, () => undefined);
  useEffect(() => { if (!account) void restore(); }, []);
  return snapshot;
}

export async function openProfile(username: string) {
  const result = await createUser(username);
  const user = USE_MOCKS ? { ...result, username } : result;
  await AsyncStorage.setItem(key, JSON.stringify(user));
  publish({ user, previews: [] });
}

export async function signOut() {
  await AsyncStorage.removeItem(key);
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
    const clip = await createClip(user.id, songPlayId);
    if (account?.user === user) saveClip(songPlayId, clip);
  } catch {
    if (account?.user === user) saveClip(songPlayId, 'error');
  }
}
