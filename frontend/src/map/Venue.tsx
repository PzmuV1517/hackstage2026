import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { DEMO_MODE, USE_MOCKS } from '../api';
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
import { LocationControls } from './navigation/LocationControls';
import { MissionNavigationSheet } from './navigation/MissionNavigationSheet';
import { approach, isMission } from './navigation/RouteCalculator';
import { useMissionNavigation } from './navigation/useMissionNavigation';
import { distance } from './navigation/WalkingGraph';
import { H, type Point } from './MapGeometry';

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
  const { missionId, demoLocation } = useLocalSearchParams<{ missionId?: string; demoLocation?: string }>();
  const [panel, setPanel] = useState<Panel>();
  const [filter, setFilter] = useState(0);
  const [layers, setLayers] = useState(initialLayers);
  const [opacity, changeOpacity] = useState(0.7);
  const [snap, setSnap] = useState(total < 560 ? 0 : 1);
  const [selected, setSelected] = useState<Pin>();
  const [suggest, setSuggest] = useState(true);
  const [collection, setCollection] = useState<Pin[]>([]);
  const height = total - 81;
  const stops = [Math.max(87, total * 0.13), Math.min(245, Math.max(207, total * 0.31)), Math.max(215, total * 0.69)];
  const cover = stops[snap];
  const missions = filter === 3;
  const current = selected && data.pins.find(p => p.id === selected.id && p.kind === selected.kind);
  const nav = useMissionNavigation(data, missions, current?.kind === 'mission' ? current : undefined,
    suggest && !selected && layers.Missions);
  const target = nav.mission ?? current;
  useEffect(() => {
    if (selected && !current) setSelected(undefined);
  }, [selected, current]);
  const pins = useMemo(() => missions ? data.pins.map(p => {
    if (!isMission(p)) return p;
    const entry = approach(p);
    return entry ? { ...p, ...entry.point } : p;
  }) : data.pins, [missions, data.pins]);
  const camera = useMapCamera(width, height, stops[0], cover, () => nav.follow(false),
    missions && nav.demo ? nav.place : undefined);
  const lastFocus = useRef<Point | undefined>(undefined);
  useEffect(() => {
    if (nav.trip?.arrived && !snap) setSnap(1);
  }, [nav.trip?.arrived]);
  useEffect(() => {
    if (!missions) return;
    if (!nav.trip) {
      if (nav.route) camera.frame(nav.route.points, cover);
      else if (nav.mission) camera.focus(nav.mission);
      else if (nav.position) camera.overview(cover);
    }
  }, [missions, nav.mission?.id, nav.route?.length, nav.demo, !!nav.trip]);
  useEffect(() => {
    if (!nav.following || !nav.position) { lastFocus.current = undefined; return; }
    if (!lastFocus.current || distance(nav.position, lastFocus.current) > 5 || nav.trip?.arrived) {
      camera.focus(nav.position);
      lastFocus.current = nav.position;
    }
  }, [nav.following, nav.position?.x, nav.position?.y, nav.trip?.arrived]);

  function recenter() {
    if (!nav.position) { open('location'); return; }
    if (nav.trip) nav.follow(true);
    camera.focus(nav.position);
  }
  const activeVideos = data.pins.some(p => p.kind === 'video');
  const caption = missions && nav.demo ? 'Demo Location · Simulated GPS · Demo estimates'
    : missions && nav.mission ? 'GPS · ' + clock(data.missionAt)
    : USE_MOCKS ? '2025 demo · ' + (data.inWindow && data.snapshot ?
    'Illustrative pins at ' + clock(data.snapshot.at) : 'No map snapshot for this time')
    : DEMO_MODE ? 'Festival clock · ' + clock(data.missionAt) : 'Festival map · Approximate positions';

  function open(next?: Panel) {
    if (next !== 'search') Keyboard.dismiss();
    setPanel(next);
    if (next && snap === 2) changeSnap(1);
  }
  function changeSnap(index: number) {
    if (nav.following && nav.position) camera.focus(nav.position, undefined, stops[index]);
    else if (nav.route && !nav.trip) camera.frame(nav.route.points, stops[index]);
    else if (selected && !nav.trip) camera.focus(selected, undefined, stops[index]);
    else camera.resize(stops[index]);
    setSnap(index);
  }
  function clear() {
    nav.end();
    setSuggest(false);
    setSelected(undefined);
    setCollection([]);
    if (snap === 2) setSnap(1);
  }
  function choose(pin: Pin, group: Pin[] = []) {
    open();
    if (nav.trip && pin.id === nav.mission?.id) {
      camera.focus(pin);
      nav.follow(false);
      return;
    }
    tick();
    nav.end();
    setSuggest(false);
    setSelected(pin);
    setCollection(group);
    setSnap(1);
    if (isMission(pin)) {
      data.followClock();
      setFilter(3);
      setLayers(old => ({ ...old, Missions: true }));
    } else {
      if (missions) setFilter(0);
      camera.focus(pin, group.length > 1 ? 8 : undefined, stops[1]);
    }
  }
  useEffect(() => {
    if (!missionId || !data.missionsReady) return;
    const pin = data.pins.find(p => p.kind === 'mission' && p.id === missionId);
    if (pin) {
      if (DEMO_MODE && demoLocation === '1' && !nav.demo) nav.changeSource(true);
      choose(pin);
      // Reopening the same target may leave the route unchanged. Restore its preview too.
      if (pin.id === nav.mission?.id && nav.route) {
        setSnap(1);
        camera.frame(nav.route.points, stops[1]);
      }
    } else {
      clear();
    }
    setFilter(3);
    router.setParams({ missionId: undefined, demoLocation: undefined });
  }, [missionId, demoLocation, data.missions, data.missionsReady]);

  function changeFilter(index: number) {
    open();
    if (missions && index === 3 && nav.trip) return;
    clear();
    setFilter(index);
    if (index === 0 || index === 3) data.followClock();
    if (index === 3) {
      setSuggest(true);
      setLayers(old => ({ ...old, Missions: true }));
      setSnap(1);
    }
  }

  return <>
    <Header panel={panel} open={open} filter={filter} change={changeFilter} narrow={width < 380} />
    <View style={{ flex: 1, overflow: 'hidden', backgroundColor: '#0b1618' }}>
      <MapLayers camera={camera} pins={pins} layers={layers} filter={filter} opacity={opacity}
        selected={target} choose={choose} navigation={missions ? nav : undefined} />
      {panel && <Pressable accessibilityLabel="Dismiss panel" style={[StyleSheet.absoluteFill, { backgroundColor: '#04061142' }]}
        onPress={() => open()} />}
      {snap !== 2 && height - cover > 104 && <>
        {panel !== 'layers' && panel !== 'location' && <Discovery pins={pins} panel={panel} open={open}
          shows={data.shows} choose={(pin, at) => {
            choose(pin);
            if (at) {
              data.showTime(at);
              setFilter(1);
              setLayers(old => ({ ...old, Stages: true }));
            }
          }} width={width} maxHeight={Math.max(96, Math.min(310, height - cover - 77))} />}
        {missions && (!panel || panel === 'location') && <LocationControls nav={nav} compact={!snap} expanded={panel === 'location'}
          toggle={() => open(panel ? undefined : 'location')}
          reset={() => { open(); nav.reset(); setSuggest(true); camera.overview(cover); }} />}
        {panel !== 'search' && panel !== 'location' && <Toolbar panel={panel} open={open} layers={layers} space={height - cover}
          toggle={key => { if (!missions || key === 'Missions') clear(); setLayers(old => ({ ...old, [key]: !old[key] })); }}
          opacity={opacity} changeOpacity={changeOpacity} zoom={factor => { camera.manual(); camera.zoom(factor); }}
          locate={missions ? recenter : undefined}
          fit={() => {
            if (!missions) clear();
            nav.follow(false);
            const overviewSnap = missions && height - stops[1] >= camera.fit * H + 74 ? 1 : 0;
            open(); setSnap(overviewSnap); camera.overview(stops[overviewSnap]);
          }} />}
        {layers.Heatmap && activeVideos && (filter === 0 || filter === 2) && !panel && height - cover > 250 &&
          <Legend bottom={cover} />}
      </>}
      <MapSheet snap={snap} stops={stops} caption={caption} change={changeSnap} close={target ? clear : undefined}>
        {!!data.error && <Press onPress={data.reload}><Label style={{ color: color.error }}>{data.error} · Retry</Label></Press>}
        {nav.mission ? <MissionNavigationSheet nav={nav} at={data.missionAt} compact={!snap} expanded={snap === 2}
          close={clear} recenter={recenter} start={() => { setSelected(nav.mission); setSnap(1); nav.start(); }} />
          : current && !isMission(current) ? <Details key={current.id + collection.length} data={data} pin={current} choose={choose}
          collection={collection} compact={!snap} expanded={snap === 2} expand={() => changeSnap(2)} /> :
          <>
            <Timeline data={data} compact={!snap} expanded={snap === 2} />
            {snap === 2 && <Recordings data={data} choose={choose} videos={data.videos} />}
          </>}
      </MapSheet>
    </View>
  </>;
}
