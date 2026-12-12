import { Tabs } from 'expo-router';
import { UserNavigation } from '../../src/components/UserNavigation';
import { DemoSessionProvider } from '../../src/map/navigation/DemoSession';
import { color } from '../../src/theme';

export default function UserLayout() {
  return <DemoSessionProvider>
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
      tabBar={props => <UserNavigation {...props} />}>
      <Tabs.Screen name="map/index" />
      <Tabs.Screen name="missions/index" />
      <Tabs.Screen name="upload/index" />
      <Tabs.Screen name="replay/index" />
      <Tabs.Screen name="profile/index" />
    </Tabs>
  </DemoSessionProvider>;
}
