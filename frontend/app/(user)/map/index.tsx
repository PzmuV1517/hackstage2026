import { useCallback, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { PanelsTopLeft } from 'lucide-react-native';
import type { ActivityBucket, Festival } from '../../../../contract/types';
import { currentUserId, demoStart, demoTime, getActivity, getFestival, getMap, getMissions } from '../../../src/api';
import { Button, Label, Pending, Wordmark } from '../../../src/components/UI';
import { useResource } from '../../../src/hooks/useResource';
import { Timeline } from '../../../src/map/Timeline';
import { Venue } from '../../../src/map/Venue';
import { breakpoint, color, fonts, icon, space, ui } from '../../../src/theme';
import { date, shift } from '../../../src/utils/time';

async function loadFestival() {
  const festival = await getFestival();
  const from = demoStart ?? festival.startsAt;
  const end = shift(from, 30);
  const { items } = await getActivity(from, Date.parse(end) < Date.parse(festival.endsAt) ? end : festival.endsAt);
  return { festival, items };
}

function Header({ festival }: { festival: Festival }) {
  const compact = useWindowDimensions().width < breakpoint.tablet;
  return <View style={[ui.between, { paddingHorizontal: compact ? space.md : space.xl, minHeight: compact ? 64 : 76 }]}>
    <Wordmark compact={compact} />
    <View style={{ flexShrink: 1, alignItems: 'center' }}>
      <Label style={{ fontFamily: fonts.medium, fontSize: compact ? 13 : 16 }}>{festival.name}</Label>
      <Label style={ui.small}>{date(festival.startsAt)} – {date(festival.endsAt)}</Label>
    </View>
    <Button accessibilityLabel="Organizer dashboard" onPress={() => router.push('/organizer')} style={ui.row}>
      <PanelsTopLeft color={color.text} size={icon.md} />
      {!compact && <Label>Organizer</Label>}
    </Button>
  </View>;
}

function FestivalMap({ festival, items }: { festival: Festival; items: ActivityBucket[] }) {
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  const [index, select] = useState(Math.max(0, items.findIndex(b => b.at === demoTime)));
  const at = items[index]?.at ?? festival.startsAt;
  const snapshot = useResource(useCallback(() => getMap(at), [at]));
  const mission = useResource(useCallback(async () => {
    if (!missionId || !currentUserId) return null;
    return (await getMissions(currentUserId)).items.find(m => m.id === missionId) ?? null;
  }, [missionId]));
  const short = useWindowDimensions().height < breakpoint.short;
  const content = <>
    <Header festival={festival} />
    {mission.error && <Pending {...mission} />}
    {snapshot.data ? <Venue key={missionId} festival={festival} snapshot={snapshot.data}
      mission={mission.data ?? undefined} dismiss={() => router.setParams({ missionId: undefined })} />
      : <Pending {...snapshot} />}
    <Timeline items={items} index={index} select={select} />
  </>;
  return short ? <ScrollView contentContainerStyle={{ minHeight: 680 }}>{content}</ScrollView> : <View style={ui.fill}>{content}</View>;
}

export default function MapScreen() {
  const result = useResource(loadFestival);
  return result.data ? <FestivalMap {...result.data} /> : <Pending {...result} />;
}
