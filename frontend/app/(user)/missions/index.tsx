import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { Flag } from 'lucide-react-native';
import { DEMO_MODE } from '../../../src/api';
import { AnimatedTabs } from '../../../src/components/AnimatedTabs';
import { Button, Label, Pending } from '../../../src/components/UI';
import { Header, type Panel } from '../../../src/map/MapControls';
import { MissionCard } from '../../../src/missions/MissionCards';
import { MissionDetails, type Selection } from '../../../src/missions/MissionDetails';
import { MissionProgress } from '../../../src/missions/MissionProgress';
import { enter, leave, move, styles } from '../../../src/missions/styles';
import { useMissions } from '../../../src/missions/useMissions';
import { color, fonts, ui } from '../../../src/theme';

const filters = [{ label: 'All' }, { label: 'Available' }, { label: 'Completed' }];
const groups = ['Available', 'Completed', 'Upcoming', 'Ended'] as const;

export default function Missions() {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const compact = width < 410;
  const [panel, open] = useState<Panel>();
  const [filter, select] = useState(0);
  const [selection, setSelection] = useState<Selection>();
  const close = useCallback(() => setSelection(undefined), []);
  const { items, error, refreshing, reload } = useMissions();
  const detail = items?.find(item => item.mission.id === selection?.id);
  const completed = items?.filter(item => item.mission.completed).length ?? 0;
  const visible = items?.filter(item => !filter || item.status === filters[filter].label);
  useFocusEffect(useCallback(() => () => { close(); open(undefined); }, [close]));

  return <View style={ui.fill}>
    <View style={ui.fill} aria-hidden={!!detail}>
      <Header panel={panel} open={open} narrow={width < 380} />
      <ScrollView showsVerticalScrollIndicator={false} scrollEnabled={!detail && !panel}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} tintColor={color.accent} />}
        contentContainerStyle={{ width: '100%', maxWidth: 650, alignSelf: 'center', flexGrow: 1, paddingHorizontal: 13,
          paddingTop: compact ? 10 : 14, paddingBottom: 24, gap: compact ? 12 : 17 }}>
        <Animated.View entering={reduced ? undefined : enter()} style={{ paddingHorizontal: 9 }}>
          <View style={[ui.row, { flexWrap: 'wrap', columnGap: 16 }]}>
            <Label accessibilityRole="header" style={[ui.title, { fontSize: compact ? 34 : 38, letterSpacing: -0.8, lineHeight: compact ? 40 : 44 }]}>Missions</Label>
            {DEMO_MODE && <View style={{ borderColor: '#bd6afa', borderWidth: 1, borderRadius: 16,
              backgroundColor: '#21152b', paddingHorizontal: 10, paddingVertical: 4 }}>
              <Label style={{ color: '#cf80ff', fontSize: compact ? 12 : 13, fontFamily: fonts.medium, letterSpacing: -0.3 }}>Demo missions</Label>
            </View>}
          </View>
          <Label style={[styles.body, { fontSize: compact ? 14 : 15.5, lineHeight: 20, letterSpacing: 0 }]}>Explore the festival. Capture the moment.</Label>
        </Animated.View>
        {!items ? <Pending error={error} retry={reload} /> : <>
          {!!error && <Button onPress={reload}><Label accessibilityRole="alert" style={styles.body}>{error} · Retry</Label></Button>}
          {!!items.length && <Animated.View entering={reduced ? undefined : enter(45)}>
            <MissionProgress completed={completed} total={items.length} />
          </Animated.View>}
          <Animated.View entering={reduced ? undefined : enter(85)}>
            <AnimatedTabs mode="missions" tabs={filters} index={filter} select={select} />
          </Animated.View>
          {groups.map((status, index) => {
            const rows = visible?.filter(item => item.status === status);
            if (!rows?.length) return null;
            return <Animated.View key={status} layout={reduced ? undefined : move}
              entering={reduced ? undefined : enter(110 + index * 35)} exiting={reduced ? undefined : leave} style={{ gap: 10 }}>
              <Label style={styles.section} accessibilityRole="header">
                {status === 'Available' ? rows.length === 1 ? 'Available mission' : 'Available missions' : status}
              </Label>
              {rows.map(item => <Animated.View key={item.mission.id} layout={reduced ? undefined : move}
                entering={reduced ? undefined : enter(60)} exiting={reduced ? undefined : leave}>
                <MissionCard item={item} open={(id, y, height) => setSelection({ id, y, height })} />
              </Animated.View>)}
            </Animated.View>;
          })}
          {!visible?.length && <Animated.View entering={reduced ? undefined : enter(100)} style={[styles.surface, ui.center, { padding: 26, gap: 10 }]}>
            <Flag size={24} color={color.purple} />
            <Label style={{ fontFamily: fonts.heading, textAlign: 'center' }}>
              {filter === 2 ? 'No completed missions yet' : filter === 1 || DEMO_MODE ? 'No missions available in this window' : 'No missions for this festival yet'}
            </Label>
            <Button onPress={filter ? () => select(0) : reload}>
              <Label style={{ color: color.accent }}>{filter ? 'See all missions' : 'Refresh'}</Label>
            </Button>
          </Animated.View>}
        </>}
      </ScrollView>
      {panel && <Pressable style={[StyleSheet.absoluteFill, { top: 46, backgroundColor: '#0007' }]}
        accessibilityLabel="Dismiss festival selector" onPress={() => open(undefined)} />}
    </View>
    {detail && selection && <MissionDetails item={detail} origin={selection} close={close} />}
  </View>;
}
