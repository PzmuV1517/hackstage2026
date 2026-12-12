import { useContext, useEffect, useMemo, useState } from 'react';
import { DEMO_MODE } from '../../api';
import { tick } from '../../components/AnimatedTabs';
import type { Point } from '../MapGeometry';
import type { MapData } from '../useMapData';
import { verifiedPlan, type Position } from './CoordinateProjection';
import { snap } from './Pathfinding';
import { begin, demoMetresPerUnit, isMission, match, nearest, routeTo, status, step,
  type Journey, type MissionPin } from './RouteCalculator';
import { useUserLocation } from './useUserLocation';
import { exampleStart } from './WalkingGraph';
import { DemoSession, UpdateDemoSession } from './DemoSession';

type Walk = { demo: Point; trip?: Journey; deviated?: boolean };
const initial = { demo: exampleStart };

export function useMissionNavigation(data: MapData, enabled: boolean, explicit: MissionPin | undefined, suggest: boolean) {
  const [demo, setDemo] = useState(DEMO_MODE);
  const [gpsEnabled, setGPS] = useState(false);
  const session = useContext(DemoSession);
  const updateSession = useContext(UpdateDemoSession);
  const [walk, setWalk] = useState<Walk>({ demo: session.position });
  const [following, follow] = useState(false);
  const [notice, inform] = useState('');
  const { trip, deviated } = walk;
  const gps = useUserLocation(enabled && gpsEnabled && !demo, !!trip && !trip.arrived);
  const metresPerUnit = demo ? demoMetresPerUnit : verifiedPlan?.metresPerUnit;
  const position: Position | undefined = demo ? { ...walk.demo, accuracy: 0 } : gps.position;
  const candidates = useMemo(() => data.pins.filter(isMission), [data.pins]);

  // A suggested mission becomes explicit on Start. Lock its identity as the user walks.
  const preview = useMemo(() => {
    if (!enabled || !position || trip || (!demo && DEMO_MODE)) return;
    if (explicit) return { pin: explicit, route: routeTo(position, explicit, data.missionAt) };
    if (suggest) return nearest(position, candidates, data.missionAt);
  }, [enabled, position?.x, position?.y, trip, demo, explicit, suggest, candidates, data.missionAt]);
  const mission = explicit ?? preview?.pin;
  const route = deviated ? undefined : trip?.route ?? preview?.route;
  const available = !!mission && status(mission, data.missionAt) === 'Available';

  useEffect(() => {
    if (!DEMO_MODE) return;
    const active = demo && mission && trip && !deviated
      ? { id: mission.id, remaining: trip.route.length - trip.travel } : undefined;
    updateSession({ at: data.missionAt, position: walk.demo, active });
  }, [data.missionAt, walk.demo, demo, mission?.id, trip, deviated, updateSession]);

  function end() {
    setWalk(current => ({ demo: current.demo }));
    follow(false);
    inform('');
  }
  function changeSource(simulated: boolean) {
    end();
    setDemo(simulated);
    setGPS(!simulated);
    if (!simulated) gps.retry();
  }
  function reset() {
    changeSource(true);
    setWalk(initial);
  }
  function start() {
    if (!route || !metresPerUnit || !available || !position) return;
    setWalk(current => ({ ...current, trip: begin(route) }));
    follow(true);
    inform('');
    tick();
  }
  function toggleWalking() {
    setWalk(current => {
      if (!current.trip || current.trip.arrived || current.deviated || !demo) return current;
      return { ...current, trip: { ...current.trip, walking: !current.trip.walking } };
    });
  }

  function relocate(p: Position) {
    if (!metresPerUnit) return;
    setWalk(current => {
      const updated = demo ? { ...current, demo: { x: p.x, y: p.y } } : current;
      if (!current.trip || current.trip.arrived) return updated;
      const matched = match(current.trip, p, p.accuracy, metresPerUnit);
      if (matched) return { ...updated, trip: matched, deviated: false };
      return { ...updated, trip: { ...current.trip, walking: false }, deviated: true };
    });
  }
  function place(p: Point) {
    if (!enabled || !demo) return;
    const snapped = snap(p);
    if (!snapped) { inform('Choose a marked walkway or plaza.'); return; }
    inform('');
    tick();
    if (trip?.arrived) end();
    relocate({ ...snapped.point, accuracy: 0 });
  }
  useEffect(() => {
    if (!demo && gps.position && trip) relocate(gps.position);
  }, [gps.position, demo]);

  useEffect(() => {
    if (!deviated || !mission || !position || !trip) return;
    const timer = setTimeout(() => {
      const next = routeTo(position, mission, data.missionAt);
      if (!next) {
        inform('No connected route. Move to a public path.');
        setWalk(current => ({ ...current, deviated: false, trip: undefined }));
        follow(false);
        return;
      }
      inform('Route updated');
      setWalk(current => ({ ...current, deviated: false, trip: {
        ...begin(next), previous: trip.previous + trip.travel, reroutes: trip.reroutes + 1,
      } }));
    }, demo ? 400 : 1500);
    return () => clearTimeout(timer);
  }, [deviated, mission, position?.x, position?.y, trip, data.missionAt, demo]);

  useEffect(() => {
    if (!gps.visible || !enabled || !demo || !trip?.walking) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsed = Math.min(0.65, (now - last) / 1000);
      last = now;
      setWalk(current => {
        if (!current.trip?.walking) return current;
        const next = step(current.trip, elapsed);
        return { demo: next.point, trip: next.trip };
      });
    }, 350);
    return () => clearInterval(timer);
  }, [enabled, demo, trip?.walking, gps.visible]);

  useEffect(() => {
    if (trip?.arrived) { tick(); inform(''); }
  }, [trip?.arrived]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => inform(''), 3000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (trip && (!enabled || !available)) end();
  }, [enabled, available, !!trip]);

  const message = notice || (deviated ? 'Recalculating route…' :
    !demo && !gpsEnabled ? 'Choose a location source.' :
    !demo && gps.message ? gps.message :
    !demo && DEMO_MODE ? 'GPS cannot guide you to a simulated mission.' :
    !route && available ? 'No connected path to this mission.' :
    !mission && suggest && enabled ? 'No reachable missions in this window.' : '');

  return { demo, position, trip, route, following, follow, place, mission, message, deviated,
    metresPerUnit, changeSource, reset, start, end, toggleWalking };
}

export type Navigation = ReturnType<typeof useMissionNavigation>;
