import { Redirect, Tabs, usePathname } from 'expo-router';
import { UserNavigation } from '../../src/components/UserNavigation';
import { DemoSessionProvider } from '../../src/map/navigation/DemoSession';
import { color } from '../../src/theme';

// Existing profile links and Zernio return URLs still target /upload.
function UploadLink({ params }: { params?: object }) {
  const { tiktok, missionId } = (params ?? {}) as { tiktok?: string; missionId?: string };
  if (tiktok === 'connected' || tiktok === 'error') {
    return <Redirect href={{ pathname: '/missions/tiktok', params: { tiktok } }} />;
  }
  return <Redirect href={{ pathname: '/missions/submit', params: missionId ? { missionId } : {} }} />;
}

export default function UserLayout() {
  const path = usePathname();
  const nested = path.startsWith('/missions/') && !path.startsWith('/missions/store');
  return <DemoSessionProvider>
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
      screenLayout={({ route, children }) => route.name === 'upload/index' ? <UploadLink params={route.params} /> : children}
      tabBar={props => nested ? null : <UserNavigation {...props} />}>
      <Tabs.Screen name="map/index" />
      <Tabs.Screen name="missions" options={{ popToTopOnBlur: true }} />
      <Tabs.Screen name="upload/index" options={{ href: null }} />
      <Tabs.Screen name="replay/index" />
      <Tabs.Screen name="profile/index" />
    </Tabs>
  </DemoSessionProvider>;
}
