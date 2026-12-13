import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import type { Challenge, ChallengeList } from '../../../contract/types';
import { getChallenges, USE_MOCKS } from '../api';
import { tick } from '../components/AnimatedTabs';
import { useAccount } from '../player/account';
import { localObjective, message, previewObjectives, socialObjective } from './model';

// Display-only "Coming soon" cards shown with the real server too; the rest stay in sample mode.
const LIVE_PREVIEWS = ['preview:follow-artist', 'preview:ferris-wheel', 'preview:rate-set'];
import { useMissions } from './useMissions';

function useFeed() {
  const account = useAccount();
  const signedOut = !USE_MOCKS && account !== undefined && !account.user;
  const local = useMissions();
  const [list, setList] = useState<ChallengeList>();
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const checking = list?.items.some(c => c.claim?.status === 'checking');
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(!AppState.currentState || AppState.currentState === 'active');
  const visible = foreground && focused;
  const previous = useRef<ChallengeList>(undefined);

  useEffect(() => {
    const before = previous.current;
    if (before && list?.items.some(c => c.claim?.status === 'passed' &&
      before.items.some(old => old.id === c.id && old.claim?.status !== 'passed'))) tick();
    previous.current = list;
  }, [list]);

  const refresh = useCallback(async () => {
    if (!USE_MOCKS && !account) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await getChallenges(controller.signal);
      if (controller.signal.aborted) return;
      // Preserve the session's offline accepts and previews. Only the server can award points.
      setList(old => USE_MOCKS && old ? old : result);
      setError('');
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e));
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [signedOut, account]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => listener.remove();
  }, []);

  useEffect(() => {
    if (visible) void refresh();
    return () => pending.current?.abort();
  }, [visible, refresh]);

  useEffect(() => {
    if (!visible || !checking || USE_MOCKS) return;
    const timer = setInterval(() => { if (!pending.current) void refresh(); }, 4000);
    return () => clearInterval(timer);
  }, [visible, checking, refresh]);

  function update(item: Challenge) {
    pending.current?.abort();
    setList(old => old && { ...old, items: old.items.map(c => c.id === item.id ? item : c) });
    if (item.claim?.status === 'passed') void refresh();
  }

  function previewLink(connected: boolean) {
    if (USE_MOCKS) setList(old => old && { ...old, tiktok: { connected, username: null } });
  }

  const items = useMemo(() => [ // TikTok challenges first, in the server's order: the first one is the featured mission
    ...(list?.items ?? []).map(socialObjective),
    ...(local.items ?? []).map(localObjective),
    ...previewObjectives.filter(item => USE_MOCKS || LIVE_PREVIEWS.includes(item.key)),
  ], [local.items, list]);

  return { items, list, local, error, signedOut, account, refresh, update, previewLink,
    reload() { local.reload(); void refresh(); } };
}

const Context = createContext<ReturnType<typeof useFeed> | null>(null);
export const useObjectives = () => useContext(Context)!;

function Feed({ children }: { children: ReactNode }) {
  return <Context.Provider value={useFeed()}>{children}</Context.Provider>;
}

export function MissionProvider({ children }: { children: ReactNode }) {
  const account = useAccount();
  return <Feed key={account?.user?.id ?? 'guest'}>{children}</Feed>;
}

export function useObjective() {
  const { missionId, challengeId, previewId, from } =
    useLocalSearchParams<{ missionId?: string; challengeId?: string; previewId?: string; from?: string }>();
  const feed = useObjectives();
  if (previewId && USE_MOCKS) {
    const item = previewObjectives.find(value => value.key === 'preview:' + previewId);
    return { ...feed, item, missing: item ? undefined : 'This mission is unavailable.', fromMap: false, generic: false };
  }
  const key = missionId && challengeId ? null : missionId ? 'location:' + missionId : 'tiktok:' + challengeId;
  const item = feed.items.find(value => value.key === key);
  const loaded = missionId ? feed.local.items : feed.list;
  const error = missionId ? feed.local.error : feed.error;
  const missing = error || (loaded || (!missionId && !challengeId) ? 'This mission is unavailable.' : undefined);
  return { ...feed, item, missing, fromMap: from === 'map', generic: !missionId && !challengeId };
}
