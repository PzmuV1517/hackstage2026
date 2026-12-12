import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useIsFocused } from 'expo-router';
import * as Location from 'expo-location';
import { projectGPS, type Reading } from './CoordinateProjection';

export function useUserLocation(enabled: boolean, navigating: boolean) {
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [attempt, retry] = useState(0);
  const [reading, update] = useState<Reading>({});
  const visible = focused && foreground;
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setForeground(state !== 'background'));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!enabled || !visible) { update({}); return; }
    let disposed = false;
    let watcher: Location.LocationSubscription | undefined;
    let timer: ReturnType<typeof setTimeout>;
    function report(message: string) {
      clearTimeout(timer);
      if (!disposed) update({ message });
    }
    function timeout() {
      clearTimeout(timer);
      timer = setTimeout(() => report('No recent GPS fix. Try again.'), 20000);
    }
    function receive(fix: Location.LocationObject) {
      if (disposed) return;
      clearTimeout(timer);
      update(projectGPS(fix));
      if (navigating) timeout();
    }
    async function locate() {
      update({ message: 'Finding your position…' });
      const permission = await Location.requestForegroundPermissionsAsync();
      if (disposed) return;
      if (!permission.granted) return report('Location permission denied. Check device settings.');
      if (!await Location.hasServicesEnabledAsync()) return report('Location services are off.');
      if (disposed) return;
      timeout();
      const options = { accuracy: Location.Accuracy.High, distanceInterval: 3, timeInterval: 2000,
        ...(Platform.OS === 'web' && { maximumAge: 0, timeout: 18000, enableHighAccuracy: true }) };
      if (navigating) {
        watcher = await Location.watchPositionAsync(options, receive, () => report('GPS unavailable. Try again.'));
        if (disposed) watcher.remove();
      } else {
        receive(await Location.getCurrentPositionAsync(options));
      }
    }
    locate().catch(() => report('GPS unavailable. Check location services.'));
    return () => { disposed = true; clearTimeout(timer); watcher?.remove(); };
  }, [enabled, navigating, visible, attempt]);
  return { ...reading, visible, retry: () => retry(n => n + 1) };
}
