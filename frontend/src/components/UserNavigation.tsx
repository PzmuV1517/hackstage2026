import type { ComponentProps } from 'react';
import type { Tabs } from 'expo-router';
import { Platform, View, useWindowDimensions } from 'react-native';
import { CirclePlus, CircleUserRound, Clapperboard, Flag, Map, SquarePlay } from 'lucide-react-native';
import { Button, Label } from './UI';
import { breakpoint, color, fonts, icon, space, ui } from '../theme';

const tabs = [
  { path: 'map', label: 'Map', Icon: Map },
  { path: 'missions', label: 'Missions', Icon: Flag },
  { path: 'upload', label: 'Upload', Icon: CirclePlus },
  { path: 'replay', label: 'Replay', Icon: SquarePlay },
  { path: 'clips', label: 'Clips', Icon: Clapperboard },
  { path: 'profile', label: 'Profile', Icon: CircleUserRound },
];

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export function UserNavigation({ state, navigateToTab }: TabBarProps) {
  const wide = useWindowDimensions().width >= breakpoint.tablet;
  // Keep the first tab clear of Expo's floating web development shortcut.
  const devInset = __DEV__ && Platform.OS === 'web' && !wide ? 48 : 0;
  return (
    <View style={[ui.line, { backgroundColor: color.bg, paddingLeft: devInset }]}>
      <View style={[ui.between, { width: '100%', maxWidth: 840, alignSelf: 'center', paddingVertical: space.sm, gap: 0 }]}>
        {tabs.map(({ path, label, Icon }) => {
          const route = state.routes.find(r => r.name === path || r.name === path + '/index');
          if (path === 'clips' && !route) return null;
          const selected = route?.key === state.routes[state.index].key;
          const tint = selected ? color.accent : route ? color.text : color.muted;
          return <Button key={path} disabled={!route} accessibilityRole="tab"
            accessibilityLabel={route ? label : label + ', coming soon'}
            accessibilityState={{ selected, disabled: !route }}
            onPress={() => route && navigateToTab(route.key)}
            style={{ flex: 1, gap: wide ? space.sm : space.xs, flexDirection: wide ? 'row' : 'column', minHeight: 50 }}>
            <Icon color={tint} size={icon.lg} strokeWidth={selected ? 2.5 : 1.8} />
            <Label style={{ color: tint, fontFamily: fonts.medium, fontSize: wide ? 15 : devInset ? 11 : 12 }}>{label}</Label>
          </Button>;
        })}
      </View>
    </View>
  );
}
