import { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { USE_MOCKS } from '../api';
import { Label } from '../components/UI';
import { Press, tick } from '../components/AnimatedTabs';
import { color, ui } from '../theme';
import { clock } from '../utils/time';
import type { Pin } from './CoordinateAdapter';
import { Details, Recordings } from './Details';
import { Discovery, Header, initialLayers, Legend, Toolbar, type Panel } from './MapControls';
import { MapLayers } from './MapLayers';
import { MapSheet } from './MapSheet';
import { Timeline } from './Timeline';
import { useMapCamera } from './useMapCamera';
import { useMapData } from './useMapData';
import { MissionList, MissionNavigationSheet } from './navigation/MissionNavigationSheet';
import { isMission, missionStatus, routeTo } from './navigation/RouteCalculator';
import { H, heatmap, userLocation } from './MapGeometry';

export function Venue(props: Parameters<typeof useMapData>[0]) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return <View style={[ui.fill, { overflow: 'hidden' }]} onLayout={({ nativeEvent: { layout } }) => {
    if (layout.width && layout.height) setSize({ width: layout.width, height: layout.height });
  }}>
    {!!size.height && <FestivalMap {...props} {...size} />}
  </View>;
}

function FestivalMap({ width, height: total, ...props }: Parameters<typeof useMapData>[0] & { width: number; height: number }) {
  const data = useMapData(props);
  const { missionId } = useLocalSearchParams<{ missionId?: string }>();
  const [panel, setPanel] = useState<Panel>();
  const [filter, setFilter] = useState(0);
  const [layers, setLayers] = useState(initialLayers);
  const [opacity, changeOpacity] = useState(heatmap.suggestedOpacity);
  const [snap, setSnap] = useState(total < 560 ? 0 : 1);
  const [selected, setSelected] = useState<Pick<Pin, 'id' | 'kind'>>();
  const [collection, setCollection] = useState<string[]>([]);
  const height = total - 81;
  const stops = [Math.max(87, total * 0.13), Math.min(245, Math.max(207, total * 0.31)), Math.max(215, total * 0.69)];
  const cover = stops[snap];
  const camera = useMapCamera(width, height, stops[0], cover);
  const missions = filter === 3;
  const current = selected && data.pins.find(p => p.id === selected.id && p.kind === selected.kind);
  const mission = current?.kind === 'mission' ? current : undefined;
  const available = mission && missionStatus(mission.mission, data.missionAt) === 'Available' && mission.mission.review !== 'pending';
  const route = useMemo(() => available ? routeTo(mission) : undefined,
    [available, mission?.id, mission?.x, mission?.y, mission?.radius, mission?.poiId]);
  const caption = layers.Heatmap && data.inWindow && data.snapshot && data.videos.length
    ? <Legend at={data.at} windowS={data.snapshot.windowS} />
    : 'Poziție demo · ' + (USE_MOCKS ? '2025 sample' : 'Beach, Please! 2026') + ' · ' + clock(data.missionAt);

  function open(next?: Panel) {
    if (next !== 'search') Keyboard.dismiss();
    setPanel(next);
    if (next && snap === 2) changeSnap(1);
  }
  function frameMission(cover: number) {
    if (mission) camera.frame([userLocation.position, ...(route?.points ?? []), mission], cover);
  }
  function changeSnap(index: number) {
    if (mission) frameMission(stops[index]);
    else if (current) camera.focus(current, undefined, stops[index]);
    else camera.resize(stops[index]);
    setSnap(index);
  }
  function clear() {
    setSelected(undefined);
    setCollection([]);
    if (snap === 2) setSnap(1);
  }
  function choose(pin: Pin, group: Pin[] = []) {
    open();
    tick();
    setSelected({ kind: pin.kind, id: pin.id });
    setCollection(group.map(p => p.id));
    setSnap(1);
    if (isMission(pin)) {
      setFilter(3);
      setLayers(old => ({ ...old, Missions: true }));
    } else {
      if (missions) setFilter(0);
      camera.focus(pin, group.length > 1 ? 8 : undefined, stops[1]);
    }
  }

  // A new selection frames once. Fresh records for the same ID leave manual pan and zoom alone.
  useEffect(() => {
    if (selected?.kind === 'mission') frameMission(stops[1]);
  }, [selected]);
  useEffect(() => {
    if (selected?.kind === 'video' && !current) clear();
  }, [selected, current]);
  useEffect(() => {
    if (!missionId || !data.missionsReady) return;
    const pin = data.pins.find(p => p.kind === 'mission' && p.id === missionId);
    if (pin) choose(pin);
    else {
      setSelected({ kind: 'mission', id: missionId });
      setFilter(3);
      setSnap(1);
    }
    router.setParams({ missionId: undefined });
  }, [missionId, data.missionsReady, data.missions]);

  function changeFilter(index: number) {
    open();
    clear();
    setFilter(index);
    if (index === 0) data.followClock();
    if (index === 3) {
      setLayers(old => ({ ...old, Missions: true }));
      setSnap(1);
    }
  }

  return <>
    <Header panel={panel} open={open} filter={filter} change={changeFilter} narrow={width < 380} />
    <View style={{ flex: 1, overflow: 'hidden', backgroundColor: '#0b1618' }}>
      <MapLayers camera={camera} pins={data.pins} layers={layers} filter={filter} opacity={opacity}
        selected={current} choose={choose} route={route} />
      {panel && <Pressable accessibilityLabel="Dismiss panel" style={[StyleSheet.absoluteFill, { backgroundColor: '#04061142' }]}
        onPress={() => open()} />}
      {snap !== 2 && height - cover > 104 && <>
        {panel !== 'layers' && <Discovery pins={data.pins} panel={panel} open={open}
          shows={data.shows} choose={(pin, at) => {
            choose(pin);
            if (at) {
              data.showTime(at);
              setFilter(1);
              setLayers(old => ({ ...old, Stages: true }));
            }
          }} width={width} maxHeight={Math.max(96, Math.min(310, height - cover - 77))} />}
        {panel !== 'search' && <Toolbar panel={panel} open={open} layers={layers} space={height - cover}
          overview={height - cover > camera.detail.step * camera.fit * H / 2 + 180}
          toggle={key => {
            if (key === 'Missions' && mission) clear();
            setLayers(old => ({ ...old, [key]: !old[key] }));
          }}
          opacity={opacity} changeOpacity={changeOpacity} zoom={factor => camera.zoom(factor)}
          locate={() => camera.focus(userLocation.position)}
          fit={() => { open(); setSnap(0); camera.overview(stops[0]); }} />}
      </>}
      <MapSheet snap={snap} stops={stops} caption={caption} change={changeSnap} close={selected ? clear : undefined}>
        {!!data.error && <Press onPress={data.reload}><Label style={{ color: color.error }}>{data.error} · Retry</Label></Press>}
        {missions && !data.missionsReady ? !data.error && <Label style={ui.small}>Loading missions…</Label>
          : mission ? <MissionNavigationSheet pin={mission} at={data.missionAt} connected={!!route} compact={!snap} expanded={snap === 2} />
          : selected?.kind === 'mission' ? <Label accessibilityLiveRegion="polite" style={ui.small}>This mission is no longer available.</Label>
          : current && !isMission(current) ? <Details key={current.kind + ':' + current.id} data={data} pin={current} choose={choose}
            collection={collection} compact={!snap} expanded={snap === 2} expand={() => changeSnap(2)} />
          : missions ? <MissionList pins={data.pins.filter(isMission)} at={data.missionAt} choose={choose} /> :
          <>
            <Timeline data={data} compact={!snap} expanded={snap === 2} />
            {snap === 2 && <Recordings data={data} choose={choose} videos={data.videos} />}
          </>}
      </MapSheet>
    </View>
  </>;
}
