import { Tabs } from 'expo-router';
import { UserNavigation } from '../../src/components/UserNavigation';
import { color } from '../../src/theme';

export default function UserLayout() {
  return <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
    tabBar={props => <UserNavigation {...props} />}>
    <Tabs.Screen name="map/index" />
    <Tabs.Screen name="missions/index" />
    {/* Register upload, replay, clips and profile here as FE2 adds their routes. */}
  </Tabs>;
}
