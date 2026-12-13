import type { ReactNode } from 'react';
import { Redirect, Tabs, usePathname } from 'expo-router';
import { UserNavigation } from '../../src/components/UserNavigation';
import { DemoSessionProvider } from '../../src/map/navigation/DemoSession';
import { useAccount } from '../../src/player/account';
import { color } from '../../src/theme';

// Zernio's TikTok return URL and old mission links still target /upload; plain /upload is the Upload tab.
function UploadLink({ params, children }: { params?: object; children: ReactNode }) {
  const { tiktok, missionId } = (params ?? {}) as { tiktok?: string; missionId?: string };
  if (tiktok === 'connected' || tiktok === 'error') {
    return <Redirect href={{ pathname: '/missions/tiktok', params: { tiktok } }} />;
  }
  if (missionId) return <Redirect href={{ pathname: '/missions/submit', params: { missionId } }} />;
  return children;
}

export default function UserLayout() {
  const path = usePathname();
  const account = useAccount();
  if (!account) return null;
  if (!account.user && path !== '/profile') return <Redirect href="/profile" />;
  const nested = path.startsWith('/missions/') && !path.startsWith('/missions/store');
  return <DemoSessionProvider>
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.bg } }}
      screenLayout={({ route, children }) => {
        if (route.name === 'profile/index') return children;
        if (!account.user) return <></>;
        return route.name === 'upload/index' ? <UploadLink params={route.params}>{children}</UploadLink> : children;
      }}
      tabBar={props => nested ? null : <UserNavigation {...props} />}>
      <Tabs.Screen name="map/index" />
      <Tabs.Screen name="missions" options={{ popToTopOnBlur: true }} />
      <Tabs.Screen name="upload/index" options={{ href: null }} />
      <Tabs.Screen name="replay/index" />
      <Tabs.Screen name="profile/index" />
    </Tabs>
  </DemoSessionProvider>;
}
