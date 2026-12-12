import { Pending } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { loadFestival } from '../../../src/map/useMapData';
import { Venue } from '../../../src/map/Venue';

export default function MapScreen() {
  const result = useResource(loadFestival);
  return result.data ? <Venue {...result.data} /> : <Pending {...result} />;
}
