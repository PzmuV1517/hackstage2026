import { useEffect, useMemo, useState } from 'react';
import { useIsFocused } from 'expo-router';
import type { ActivityBucket, Festival, MapSnapshot, Mission, Performance } from '../../../contract/types';
import { demoStart, demoTime, getActivity, getFestival, getMap, getPerformances, USE_MOCKS } from '../api';
import { shift } from '../utils/time';
import { mapPins } from './CoordinateAdapter';
import { festivalNow, festivalTime } from './festivalTime';
import { useMissionFeed } from './useMissionFeed';

export async function loadFestival(userId: string) {
  const [festival, performances] = await Promise.all([getFestival(), getPerformances()]);
  const local = (iso: string) => festivalTime(Date.parse(iso), festival.startsAt);
  const shows = performances.items.map(show => ({
    ...show, startsAt: local(show.startsAt), endsAt: local(show.endsAt),
    setlist: show.setlist.map(song => ({ ...song, startsAt: local(song.startsAt) })),
  })).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return { festival, shows, userId };
}

type Inputs = { festival: Festival; shows: Performance[]; userId: string };
const empty: MapSnapshot['videos'] = [];
const noMissions: Mission[] = [];
const replay = !!demoTime && !USE_MOCKS;

export function useMapData({ festival, shows, userId }: Inputs) {
  const focused = useIsFocused();
  const { feed, reload } = useMissionFeed(userId);
  const missions = feed?.error ? noMissions : feed?.items ?? noMissions;
  const [initialTime] = useState(festivalNow);
  const now = feed?.now ?? initialTime;
  // Follow the festival clock until the user scrubs or selects a performance.
  const [cursor, setCursor] = useState<{ start: string; index: number }>();
  const minute = festivalTime(Math.floor(Date.parse(now) / 60000) * 60000, festival.startsAt);
  const windowStart = replay ? cursor?.start ?? shift(minute, -15) : demoStart;
  const days = useMemo(() => {
    if (windowStart) return [windowStart];
    const list = [];
    for (let from = festival.startsAt; Date.parse(from) < Date.parse(festival.endsAt); from = shift(from, 1440)) list.push(from);
    return list;
  }, [festival, windowStart]);
  const [day, setDay] = useState(0);
  const [activity, setActivity] = useState<{ start: string; items: ActivityBucket[] }>();
  const [snapshot, setSnapshot] = useState<MapSnapshot>();
  const [activityError, setActivityError] = useState('');
  const [mapError, setMapError] = useState('');
  const start = days[day] ?? festival.startsAt;
  const end = windowStart ? shift(start, 30) : days[day + 1] ?? festival.endsAt;
  const bucketS = windowStart ? 60 : 300;
  const buckets = activity && activity.start === start ? activity.items : [];
  const selected = cursor?.index ?? (demoTime ? Math.max(0,
    Math.round((Date.parse(replay ? minute : demoTime) - Date.parse(start)) / 60000)) : 0);
  const at = buckets[selected]?.at ?? shift(start, selected * bucketS / 60);

  useEffect(() => {
    if (!focused || !feed || feed.signal.aborted) return;
    const controller = new AbortController();
    const { signal } = controller;
    getActivity(start, end, bucketS, signal).then(({ items }) => {
      if (signal.aborted) return;
      const normalized = items.filter(b => Date.parse(b.at) < Date.parse(end)).map(b => ({
        ...b, at: festivalTime(Date.parse(b.at), start),
      }));
      setActivity({ start, items: normalized });
      setActivityError('');
    }).catch(e => {
      if (signal.aborted) return;
      setActivity(undefined);
      setActivityError(e.message);
    });
    return () => controller.abort();
  }, [focused, feed, start, end, bucketS]);

  useEffect(() => {
    if (!focused || !feed || feed.signal.aborted) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      getMap(at, 300, signal).then(data => {
        if (signal.aborted) return;
        setSnapshot(data);
        setMapError('');
      }).catch(e => {
        if (signal.aborted) return;
        setSnapshot(undefined);
        setMapError(e.message);
      });
    }, 110);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [focused, feed, at]);

  const inWindow = snapshot && snapshot.windowS === 300 && Date.parse(at) === Date.parse(snapshot.at);
  const videos = inWindow ? snapshot.videos : empty;
  const pins = useMemo(() => mapPins(festival, USE_MOCKS, videos, missions, shows), [festival, videos, missions, shows]);
  function changeDay(next: number) {
    if (next === day) return;
    setCursor(undefined);
    setDay(next);
  }
  function showTime(iso: string) {
    if (USE_MOCKS) return;
    if (replay) {
      setCursor({ start: shift(iso, -15), index: 15 });
      return;
    }
    const index = days.findLastIndex(d => Date.parse(d) <= Date.parse(iso));
    if (index < 0 || Date.parse(iso) >= Date.parse(festival.endsAt)) return;
    setDay(index);
    setCursor({ start: days[index], index: Math.floor((Date.parse(iso) - Date.parse(days[index])) / (bucketS * 1000)) });
  }
  return { pins, shows, missions, videos, at, missionAt: now, day, days, changeDay,
    buckets, selected, select: (index: number) => setCursor({ start, index }), bucketS, snapshot,
    inWindow, error: feed?.error || activityError || mapError, reload, showTime,
    missionsReady: !!feed?.items && !feed.error && !feed.signal.aborted,
    followClock: () => { if (replay) setCursor(undefined); } };
}

export type MapData = ReturnType<typeof useMapData>;
