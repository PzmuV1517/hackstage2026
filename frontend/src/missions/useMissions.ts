import { useEffect, useMemo, useRef } from 'react';
import type { Festival, Mission } from '../../../contract/types';
import { getFestival, USE_MOCKS } from '../api';
import { tick } from '../components/AnimatedTabs';
import { useResource } from '../hooks/useResource';
import { mapPins } from '../map/CoordinateAdapter';
import { useMissionFeed } from '../map/useMissionFeed';
import { isMission, missionStatus } from '../map/navigation/RouteCalculator';
import { useAccount } from '../player/account';

function present(items: Mission[], festival: Festival, at: string) {
  const pins = mapPins(festival, USE_MOCKS, [], items, []).filter(isMission);
  const sites = [...festival.places, ...festival.stages];
  return items.map(mission => {
    const pin = pins.find(p => p.id === mission.id);
    const site = sites.find(p => p.x === mission.x && p.y === mission.y);
    const status = missionStatus(mission, at);
    const stand = site?.name === 'Coca-Cola stand';
    const chorus = USE_MOCKS && mission.id === 'm_2';
    return {
      mission, status, mapped: !!pin,
      location: site?.name ?? (chorus ? 'Left side of the stage' : 'Mission area'),
      image: stand ? require('./assets/stand.jpg') : require('./assets/stage.jpg'),
      description: mission.instructions ? mission.instructions : stand && USE_MOCKS ? 'From the stand, frame the crowd with the stage in the background.'
        : chorus ? 'Capture the crowd singing along as the chorus begins.'
        : 'Record the moment at the mission location during the recording window.',
    };
  });
}

export type MissionItem = ReturnType<typeof present>[number];

export function useMissions() {
  const account = useAccount();
  const userId = account?.user?.id ?? '';
  const ready = USE_MOCKS || account !== undefined;
  const venue = useResource(getFestival);
  const { feed, refreshing, reload } = useMissionFeed(userId, ready);
  const previous = useRef<typeof feed>(undefined);

  useEffect(() => {
    const old = previous.current;
    if (feed && old?.userId === feed.userId &&
      feed.items?.some(m => m.completed && old.items?.some(p => p.id === m.id && !p.completed))) tick();
    previous.current = feed;
  }, [feed]);

  const items = useMemo(() => feed?.items && venue.data ? present(feed.items, venue.data, feed.now) : undefined,
    [feed, venue.data]);
  return { items, error: venue.error || feed?.error, refreshing, reload: () => {
    if (venue.error) venue.retry();
    reload();
  } };
}
