import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import type { Profile } from '../../../contract/types';
import type { Catalog, Edition, Filters, Snapshot } from '../../../contract/operations';
import { ApiError, operations } from '../api';

export const lime = '#c4ff32',
  violet = '#cb61ff';
export const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-US'));
export const rate = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 + '%' : '—');
export const elapsed = (n: number | null) =>
  n == null ? '—' : Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
export const when = (v: string | null, tz = 'Europe/Bucharest', short = false) =>
  v
    ? new Date(v).toLocaleString('en-GB', {
        timeZone: tz,
        day: short ? undefined : 'numeric',
        month: short ? undefined : 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
export const wall = (v: string, tz: string) =>
  new Date(v).toLocaleString('sv-SE', { timeZone: tz }).slice(0, 16).replace(' ', 'T');
export function instant(v: string, tz: string) {
  const ms = Date.parse(v + 'Z');
  const offset = (n: number) => Date.parse(wall(new Date(n).toISOString(), tz) + 'Z') - n;
  const utc = new Date(ms - offset(ms - offset(ms))).toISOString();
  if (wall(utc, tz) !== v) throw Error('This local time does not exist in the event timezone.');
  return utc;
}
export function nav(section: string, params: Record<string, string> = {}) {
  router.navigate({ pathname: section === 'overview' ? '/organizer' : '/organizer/' + section, params });
}
export type Desk = {
  user: Profile;
  catalog: Catalog;
  edition: Edition;
  filters: Filters;
  data: Snapshot;
  refresh: () => void;
  canEdit: boolean;
  revision: number;
  alerts: boolean;
  toggleAlerts: () => void;
};
export const Context = createContext<Desk | null>(null);
export const useDesk = () => useContext(Context)!;
type Params = Record<string, string | number | undefined>;
export function useRead<T>(endpoint: string, params: Params = {}, revision = 0, enabled = true) {
  const key = endpoint + JSON.stringify(params);
  const [result, set] = useState<{ key: string; data?: T; error?: string; forbidden?: boolean }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    operations<T>(endpoint, params, undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) set({ key, data });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && e.status === 403) set({ key, error: e.message, forbidden: true });
        else set((old) => ({ key, data: old?.key === key ? old.data : undefined, error: e.message }));
      });
    return () => controller.abort();
  }, [key, attempt, revision, enabled]);
  return { ...(enabled && result?.key === key ? result : {}), retry: () => retry((a) => a + 1) };
}
export function useList<T>(path: string, params: Params = {}, enabled = true) {
  const { filters, revision } = useDesk();
  return useRead<T>(path, { ...filters, ...params }, revision, enabled);
}
export function useWrite() {
  const { filters, refresh } = useDesk();
  const [busy, working] = useState(false);
  const [note, show] = useState('');
  const lock = useRef(false);
  async function save(path: string, body: Record<string, unknown>, success: string, done?: () => void) {
    if (lock.current) return;
    lock.current = true;
    working(true);
    show('');
    try {
      await operations(path, { ...filters }, body);
      refresh();
      show(success);
      done?.();
    } catch (e) {
      show(e instanceof Error ? e.message : 'Save failed. Try again.');
    } finally {
      lock.current = false;
      working(false);
    }
  }
  return {
    save,
    busy,
    show,
    feedback: note ? (
      <div role="status" className="notice">
        {note}
      </div>
    ) : null,
  };
}
export function Waiting({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="notice" role="alert">
      {error} <button onClick={retry}>Retry</button>
    </div>
  ) : (
    <div aria-label="Loading" role="status" className="skeleton">
      <i />
      <i />
      <i />
    </div>
  );
}
export function Blank({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="row split">
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Pages({ page, count, change }: { page: number; count: number; change: (n: number) => void }) {
  return (
    <div className="row">
      <button disabled={!page} onClick={() => change(page - 1)}>
        Previous
      </button>
      <small>
        Page {page + 1} · {fmt(count)} results
      </small>
      <button disabled={(page + 1) * 12 >= count} onClick={() => change(page + 1)}>
        Next
      </button>
    </div>
  );
}
export function Numbers({ values }: { values: Record<string, string | number | null> }) {
  return (
    <div className="numbers">
      {Object.entries(values).map(([k, v]) => (
        <div key={k} className="box">
          <small>{k}</small>
          <strong>{typeof v === 'string' ? v : fmt(v)}</strong>
        </div>
      ))}
    </div>
  );
}
