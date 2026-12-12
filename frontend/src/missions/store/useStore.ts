import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import type { RewardStore } from '../../../../contract/types';
import { getRewardStore, USE_MOCKS } from '../../api';
import { useAccount } from '../../player/account';
import { message } from '../model';
import { previewStore } from './demo';

export function useStore({ watch = false, earnings }: { watch?: boolean; earnings?: number } = {}) {
  const account = useAccount();
  const owner = account?.user?.id ?? (account && USE_MOCKS ? 'guest' : '');
  const focused = useIsFocused();
  const [result, setResult] = useState<{ owner: string; data?: RewardStore; error?: string }>();
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (!owner || !focused) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const data = USE_MOCKS ? await previewStore(owner) : await getRewardStore(controller.signal);
      if (!controller.signal.aborted) setResult({ owner, data });
    } catch (error) {
      if (!controller.signal.aborted) setResult({ owner, error: message(error) });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [owner, focused]);

  useEffect(() => {
    if (!focused || !owner) return;
    void refresh();
    const foreground = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const timer = watch && !USE_MOCKS ? setInterval(() => {
      if (!pending.current && AppState.currentState === 'active') void refresh();
    }, 12000) : undefined;
    return () => { pending.current?.abort(); foreground.remove(); clearInterval(timer); };
  }, [refresh, focused, owner, earnings, watch]);

  const current = result?.owner === owner ? result : undefined;
  return { ...current, owner, refresh, signedOut: !!account && !owner };
}
