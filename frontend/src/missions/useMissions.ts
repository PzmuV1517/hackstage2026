import { useContext, useEffect, useMemo, useRef } from 'react';
import type { Festival, Mission } from '../../../contract/types';
import { DEMO_MODE, getFestival, USE_MOCKS } from '../api';
import { tick } from '../components/AnimatedTabs';
import { useResource } from '../hooks/useResource';
import { mapPins } from '../map/CoordinateAdapter';
import { useMissionFeed } from '../map/useMissionFeed';
import { DemoSession } from '../map/navigation/DemoSession';
import { demoMetresPerUnit, isMission, missionStatus, routeTo, walkingEstimate } from '../map/navigation/RouteCalculator';
import { useAccount } from '../player/account';

type Session = React.ContextType<typeof DemoSession>;

function present(items: Mission[], festival: Festival, at: string, session: Session) {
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
    const remaining = DEMO_MODE && pin && status === 'Available' ? session.active?.id === mission.id
      ? session.active.remaining : routeTo(session.position, pin, time)?.length : undefined;
    const estimate = remaining === undefined ? undefined : walkingEstimate(remaining, demoMetresPerUnit);
    const stand = site?.name === 'Coca-Cola stand';
    const chorus = USE_MOCKS && mission.id === 'm_2';
    return {
      mission, status, estimate,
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
  const session = useContext(DemoSession);
  const venue = useResource(getFestival);
  const { feed, refreshing, reload } = useMissionFeed(userId, ready);
  const previous = useRef<typeof feed>(undefined);

  useEffect(() => {
    const old = previous.current;
    if (feed && old?.userId === feed.userId &&
      feed.items?.some(m => m.completed && old.items?.some(p => p.id === m.id && !p.completed))) tick();
    previous.current = feed;
  }, [feed]);

  const items = useMemo(() => feed?.items && venue.data ? present(feed.items, venue.data, feed.now, session) : undefined,
    [feed, venue.data, session]);
  return { items, error: venue.error || feed?.error, refreshing, reload: () => {
    if (venue.error) venue.retry();
    reload();
  } };
}
