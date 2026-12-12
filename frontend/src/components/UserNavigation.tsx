import type { ComponentProps } from 'react';
import type { Tabs } from 'expo-router';
import { Platform, useWindowDimensions, View } from 'react-native';
import { CircleUserRound, Flag, Map, SquarePlay, Trophy } from 'lucide-react-native';
import { AnimatedTabs } from './AnimatedTabs';
import { color } from '../theme';

const tabs = [
  { path: 'map', label: 'Map', Icon: Map },
  { path: 'missions', label: 'Missions', Icon: Flag },
  { path: 'upload', label: 'Challenges', Icon: Trophy },
  { path: 'replay', label: 'Replay', Icon: SquarePlay },
  { path: 'profile', label: 'Profile', Icon: CircleUserRound },
];

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export function UserNavigation({ state, navigateToTab }: TabBarProps) {
  const { width } = useWindowDimensions();
  const avoidDevTools = __DEV__ && Platform.OS === 'web' && width < 380;
  const routes = tabs.map(tab => state.routes.find(r => r.name === tab.path || r.name === tab.path + '/index'));
  return <View style={{ backgroundColor: '#101116', borderColor: color.rim, borderTopWidth: 1,
    borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 3, paddingBottom: 5 }}>
    <View style={{ width: '100%', maxWidth: 780, alignSelf: 'center', paddingRight: 8, paddingLeft: avoidDevTools ? 50 : 8 }}>
      <AnimatedTabs mode="nav" tabs={tabs.map((t, i) => ({ ...t, disabled: !routes[i] }))}
        index={routes.findIndex(r => r?.key === state.routes[state.index].key)}
        select={i => { const route = routes[i]; if (route) navigateToTab(route.key); }} />
    </View>
  </View>;
}
