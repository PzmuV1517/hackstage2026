import { useCallback } from 'react';
import { Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { loadFestival } from '../../../src/map/useMapData';
import { Venue } from '../../../src/map/Venue';
import { useAccount } from '../../../src/player/account';

export default function MapScreen() {
  const userId = useAccount()?.user?.id ?? '';
  const result = useResource(useCallback(() => loadFestival(userId), [userId]));
  return result.data ? <Venue {...result.data} /> : <Pending {...result} />;
}
