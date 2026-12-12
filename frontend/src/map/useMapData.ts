import { useEffect, useMemo, useState } from 'react';
import type { ActivityBucket, Festival, MapSnapshot, Mission, Performance } from '../../../contract/types';
import { currentUserId, demoStart, demoTime, getActivity, getFestival, getMap, getMissions, getPerformances, USE_MOCKS } from '../api';
import { shift } from '../utils/time';
import { mapPins } from './CoordinateAdapter';

export async function loadFestival() {
  const [festival, shows, missions] = await Promise.all([
    getFestival(), getPerformances(), currentUserId ? getMissions(currentUserId) : { items: [] },
  ]);
  return { festival, shows: shows.items, missions: missions.items };
}

type Inputs = { festival: Festival; shows: Performance[]; missions: Mission[] };
const empty: MapSnapshot['videos'] = [];

export function useMapData({ festival, shows, missions }: Inputs) {
  // A festival day continues past midnight to the next opening hour.
  const days = useMemo(() => {
    if (demoStart) return [demoStart];
    const list = [];
    for (let from = festival.startsAt; Date.parse(from) < Date.parse(festival.endsAt); from = shift(from, 1440)) list.push(from);
    return list;
  }, [festival]);
  const [day, setDay] = useState(0);
  const [selected, select] = useState(0);
  const [buckets, setBuckets] = useState<ActivityBucket[]>([]);
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const start = days[day] ?? festival.startsAt;
  const end = demoStart ? shift(start, 30) : days[day + 1] ?? festival.endsAt;
  const bucketS = USE_MOCKS ? 60 : 300;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError('');
    getActivity(start, end, bucketS, signal).then(({ items }) => {
      if (signal.aborted) return;
      const normalized = items.filter(b => Date.parse(b.at) < Date.parse(end)).map(b => ({
        ...b, at: shift(start, Math.round((Date.parse(b.at) - Date.parse(start)) / 60000)),
      }));
      setBuckets(normalized);
      select(Math.max(0, normalized.findIndex(b => b.at === demoTime)));
    }).catch(e => { if (!signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [start, end, bucketS, attempt]);

  const at = buckets[selected]?.at ?? start;
  useEffect(() => {
    if (!buckets.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      getMap(at, 300, signal).then(data => {
        if (!signal.aborted) setSnapshot(data);
      }).catch(e => { if (!signal.aborted) setError(e.message); });
    }, 110);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [at, buckets, attempt]);

  const inWindow = snapshot && (USE_MOCKS ?
    Math.abs(Date.parse(snapshot.at) - Date.parse(at)) <= snapshot.windowS * 500 : Date.parse(at) === Date.parse(snapshot.at));
  const videos = inWindow ? snapshot.videos : empty;
  const pins = useMemo(() => mapPins(festival, USE_MOCKS, videos, missions, shows), [festival, videos, missions, shows]);
  const changeDay = (next: number) => {
    if (next === day) return;
    setBuckets([]);
    setSnapshot(undefined);
    select(0);
    setDay(next);
  };
  return { pins, shows, missions, videos, at, day, days, changeDay, buckets, selected, select, bucketS, snapshot,
    inWindow, error, reload: () => retry(n => n + 1) };
}

export type MapData = ReturnType<typeof useMapData>;
