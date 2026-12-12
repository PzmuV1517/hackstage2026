import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { Festival, Mission } from '../../../contract/types';
import { currentUserId, getFestival, getMissions, USE_MOCKS } from '../api';
import { tick } from '../components/AnimatedTabs';
import { mapPins } from '../map/CoordinateAdapter';
import { DemoSession } from '../map/navigation/DemoSession';
import { demoMetresPerUnit, isMission, missionStatus, routeTo, walkingEstimate } from '../map/navigation/RouteCalculator';
import { useAccount } from '../player/account';

type Data = { userId: string; items: Mission[]; festival: Festival; at: string };
type Session = React.ContextType<typeof DemoSession>;

function present({ items, festival, at }: Data, session: Session) {
  const time = USE_MOCKS ? session.at : at;
  const pins = mapPins(festival, USE_MOCKS, [], items, []).filter(isMission);
  const sites = [...festival.places, ...festival.stages];
  return items.map(mission => {
    const pin = pins.find(p => p.id === mission.id);
    const site = sites.find(p => p.x === mission.x && p.y === mission.y);
    const state = missionStatus(mission, time);
    const status = state === 'Outside window'
      ? Date.parse(time) < Date.parse(mission.startsAt) ? 'Upcoming' : 'Ended'
      : state;
    const remaining = pin && status === 'Available' ? session.active?.id === mission.id
      ? session.active.remaining : routeTo(session.position, pin, time)?.length : undefined;
    const estimate = remaining === undefined ? undefined : walkingEstimate(remaining, demoMetresPerUnit);
    const stand = site?.name === 'Coca-Cola stand';
    const chorus = USE_MOCKS && mission.id === 'm_2';
    return {
      mission, status, estimate,
      location: site?.name ?? (chorus ? 'Left side of the stage' : 'Mission area'),
      image: stand ? require('./assets/stand.jpg') : require('./assets/stage.jpg'),
      description: stand && USE_MOCKS ? 'From the stand, frame the crowd with the stage in the background.'
        : chorus ? 'Capture the crowd singing along as the chorus begins.'
        : 'Record the moment at the mission location during the recording window.',
    };
  });
}

export type MissionItem = ReturnType<typeof present>[number];

export function useMissions() {
  const account = useAccount();
  const userId = USE_MOCKS ? currentUserId : account?.user?.id ?? currentUserId;
  const ready = USE_MOCKS || account !== undefined;
  const session = useContext(DemoSession);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const previous = useRef<Data | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    if (!ready) return;
    if (!userId) {
      setError('Open Profile to set up your Crowdly account and load missions.');
      setRefreshing(false);
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let festival: Festival | undefined;
    async function refresh(id: string) {
      try {
        const [response, venue] = await Promise.all([getMissions(id), festival ?? getFestival()]);
        if (!active) return;
        festival = venue;
        setData({ userId: id, items: response.items, festival, at: new Date().toISOString() });
        setError('');
      } catch (e) {
        if (active) {
          setError(e instanceof Error ? e.message : 'Could not load missions.');
          // Keep the last confirmed progress, but keep expired recording windows closed.
          setData(last => last && { ...last, at: new Date().toISOString() });
        }
      } finally {
        if (active) {
          setRefreshing(false);
          if (!USE_MOCKS && AppState.currentState === 'active') timer = setTimeout(() => refresh(id), 15000);
        }
      }
    }
    setError('');
    void refresh(userId);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') retry(n => n + 1);
      else clearTimeout(timer);
    });
    return () => { active = false; clearTimeout(timer); listener.remove(); };
  }, [userId, ready, attempt]));

  useEffect(() => {
    const old = previous.current;
    if (data && old?.userId === data.userId &&
      data.items.some(m => m.completed && old.items.some(p => p.id === m.id && !p.completed))) tick();
    previous.current = data;
  }, [data]);

  const items = useMemo(() => data && data.userId === userId ? present(data, session) : undefined,
    [data, session, userId]);
  return { items, error, refreshing, reload: () => { setRefreshing(true); retry(n => n + 1); } };
}
