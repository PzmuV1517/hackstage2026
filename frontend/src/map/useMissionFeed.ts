import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { Mission } from '../../../contract/types';
import { demoTime, getMissions, USE_MOCKS } from '../api';
import { festivalNow } from './festivalTime';

type Feed = { userId: string; items?: Mission[]; now: string; signal: AbortSignal; error?: string };

// Each tab only polls while visible. Returning from Upload immediately starts a new cycle.
export function useMissionFeed(userId: string, ready = true) {
  const [feed, setFeed] = useState<Feed>();
  const [attempt, retry] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useFocusEffect(useCallback(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    function stop() {
      clearTimeout(timer);
      controller?.abort();
    }
    async function refresh() {
      stop();
      controller = new AbortController();
      const { signal } = controller;
      let delay = 15000;
      try {
        const { items } = await getMissions(userId, signal);
        if (signal.aborted) return;
        const now = USE_MOCKS && demoTime ? demoTime : festivalNow();
        setFeed({ userId, items, now, signal });
        for (const mission of items) {
          for (const boundary of [mission.startsAt, mission.endsAt]) {
            const remaining = Date.parse(boundary) - Date.parse(now);
            if (remaining > 0) delay = Math.min(delay, remaining);
          }
        }
      } catch (e) {
        if (signal.aborted) return;
        const error = e instanceof Error ? e.message : 'Could not load missions.';
        const now = festivalNow();
        setFeed(last => ({ userId, items: last?.userId === userId ? last.items : undefined, now, signal, error }));
      }
      setRefreshing(false);
      if (!USE_MOCKS) timer = setTimeout(refresh, delay);
    }
    if (!AppState.currentState || AppState.currentState === 'active') void refresh();
    const listener = AppState.addEventListener('change', state => state === 'active' ? void refresh() : stop());
    return () => { stop(); listener.remove(); };
  }, [userId, ready, attempt]));

  return { feed: feed?.userId === userId ? feed : undefined, refreshing,
    reload: () => { setRefreshing(true); retry(n => n + 1); } };
}
