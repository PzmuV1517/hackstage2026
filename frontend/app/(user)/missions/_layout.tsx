import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { MissionProvider } from '../../../src/missions/MissionProvider';
import { color } from '../../../src/theme';

export const unstable_settings = { anchor: 'index' };

export default function MissionsLayout() {
  const reduced = useReducedMotion();
  return <MissionProvider>
    <Stack screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'fade_from_bottom',
      contentStyle: { backgroundColor: color.bg } }} />
  </MissionProvider>;
}
