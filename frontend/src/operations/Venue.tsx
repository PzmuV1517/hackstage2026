import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  Check,
  Cross,
  Flag,
  Flame,
  Gift,
  Grid2X2,
  Layers,
  MapPin,
  Maximize,
  Minimize,
  Minus,
  Music2,
  Navigation,
  Plus,
  Radio,
  Utensils,
  Video,
  X,
} from 'lucide-react-native';
import type { Place } from '../../../contract/operations';
import { W, H, places } from '../map/MapGeometry';
import { Ground } from '../map/MapLayers';
import { Heatmap } from '../map/Heatmap';
import { nav, useDesk, when } from './desk';
import './venue.css';

const layers = [
  ['Recording Density', Video],
  ['Crowd Energy', Flame],
  ['Mission Activity', Flag],
  ['Content Coverage', Grid2X2],
  ['Stage Activity', Radio],
  ['Reward Locations', Gift],
] as const;
const initial = { x: 0, y: 0, k: 1 };
const labels = [
  'Recordings · few to many',
  'No engagement analysis · not a safety measure',
  'Submissions / verified',
  'Coverage · 2+ recordings for multiple angles',
  'Contributors per stage',
  'Offers · matched locations',
];
export function Venue({ full = false }: { full?: boolean }) {
  const { data, edition, filters } = useDesk();
  const params = useLocalSearchParams<{ site?: string }>();
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const [size, resize] = useState({ w: 920, h: 500 });
  const [camera, set] = useState(initial);
  const [expanded, expand] = useState(false);
  const [tray, toggle] = useState<boolean>();
  const [enabled, enable] = useState([true, false, false, false, false, false]);
  const [selected, choose] = useState(full ? params.site : undefined);
  const [cluster, inspect] = useState<number>();
  const [moving, move] = useState(false);
  const sites = useMemo(() => {
    const list = [...data.sites];
    if (!edition.readOnly)
      for (const p of places) {
        if (
          !['stage', 'music', 'medical', 'food', 'gate', 'vip', 'wc'].includes(p.kind) ||
          (p.level > 0 && p.kind !== 'music')
        )
          continue;
        if (list.some((s) => s.name === p.name || s.name === p.note || Math.hypot(s.x * W - p.x, s.y * H - p.y) < 9))
          continue;
        list.push({ id: p.id, name: p.name, kind: p.kind, x: p.x / W, y: p.y / H });
      }
    return list;
  }, [edition, data.sites]);
  useEffect(() => {
    if (!ref.current) return;
    const watcher = new ResizeObserver(([entry]) =>
      resize({ w: entry.contentRect.width, h: entry.contentRect.height })
    );
    watcher.observe(ref.current!);
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        expand(false);
        choose(undefined);
        inspect(undefined);
      }
    };
    window.addEventListener('keydown', esc);
    return () => {
      watcher.disconnect();
      window.removeEventListener('keydown', esc);
    };
  }, [edition.readOnly]);
  useEffect(() => {
    set(initial);
    inspect(undefined);
    choose(full ? params.site : undefined);
  }, [filters, params.site, full]);
  const { w, h } = size;
  const compact = w < 620;
  const visible = tray ?? !compact;
  // Orthographic tilt. Ground, heat field, POIs and recordings share the same projection.
  const tilt = Math.min(1, Math.max(0.5, (h / w) * 1.16));
  const sx = Math.min(w / W, h / H / tilt) * camera.k,
    sy = sx * tilt;
  const left = (w - W * sx) / 2 + camera.x + (compact ? 0 : w * 0.033),
    top = (h - H * sy) / 2 + camera.y;
  const pos = (x: number, y: number): CSSProperties => ({ left: left + x * W * sx, top: top + y * H * sy });
  function zoom(factor: number, x = w / 2, y = h / 2) {
    set((old) => {
      const k = Math.min(6, Math.max(0.65, old.k * factor)),
        d = 1 - k / old.k;
      return { k, x: old.x + (x - w / 2 - old.x - (compact ? 0 : w * 0.033)) * d, y: old.y + (y - h / 2 - old.y) * d };
    });
  }
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.site-details,.layer-list')) return;
      e.preventDefault();
      const bounds = el.getBoundingClientRect();
      zoom(
        Math.exp(-Math.max(-160, Math.min(160, e.deltaY)) * 0.0018),
        e.clientX - bounds.left,
        e.clientY - bounds.top
      );
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [w, h, compact, edition.readOnly]);
  const heat = useMemo(() => data.cells.map((c) => ({ x: c.x * W, y: c.y * H, weight: c.total })), [data.cells]);
  const site = sites.find((p) => p.id === selected);
  const groups = useMemo(() => {
    const result: typeof data.cells = [];
    for (const c of data.cells) {
      const other = result.find(
        (a) => a.site === c.site && Math.abs(a.x - c.x) * W * sx < 76 && Math.abs(a.y - c.y) * H * sy < 52
      );
      if (!other) result.push({ ...c });
      else {
        const sum = other.total + c.total;
        other.x = (other.x * other.total + c.x * c.total) / sum;
        other.y = (other.y * other.total + c.y * c.total) / sum;
        other.total = sum;
      }
    }
    return result;
  }, [data.cells, sx, sy]);
  const recording = cluster == null ? undefined : groups[cluster];
  const focus = recording ? sites.find((p) => p.id === recording.site) : site;
  const tasks = (p: Place) => data.tasks.filter((t) => t.site === p.id);
  const offers = (p: Place) =>
    data.inventory.filter((r) => r.active && r.location.toLowerCase() === p.name.toLowerCase());
  const coverage = (p: Place) => (p.kind === 'stage' ? data.coverage : data.zones).find((s) => s.site === p.id);
  const shows = (p: Place) => data.shows.filter((s) => s.stageId === p.id);
  const named = enabled[5]
    ? data.inventory.filter((r) => r.active && !sites.some((s) => offers(s).includes(r))).map((r) => r.location)
    : [];
  if (edition.readOnly) return <div className="box">No verified venue plan is available for this archive.</div>;
  return (
    <div
      ref={ref}
      className={'venue' + (expanded ? ' fullscreen' : '') + (full ? ' dedicated' : '') + (moving ? ' moving' : '')}
      aria-label="Festival Command Map"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button,.site-details,.layer-list,select') || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(true);
        drag.current = { px: e.clientX, py: e.clientY, x: camera.x, y: camera.y };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) set((old) => ({ ...old, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
      }}
      onLostPointerCapture={() => {
        move(false);
        drag.current = null;
      }}
    >
      <div
        className="ground"
        style={{
          width: W,
          height: H,
          transform: 'translate(' + left + 'px,' + top + 'px) scale(' + sx + ',' + sy + ')',
        }}
      >
        <Ground />
        <Heatmap points={heat} opacity={enabled[0] ? 1 : 0} />
      </div>
      <div className="tint" />
      {enabled[0] &&
        groups.map((c, i) => (
          <button
            className="cluster marker"
            key={i}
            style={pos(c.x, c.y)}
            title={c.total + ' recordings'}
            onClick={() => {
              choose(undefined);
              inspect(i);
            }}
          >
            <Video size={12} />
            {c.total}
          </button>
        ))}
      {sites.map((p) => {
        const stage = p.kind === 'stage',
          count = coverage(p)?.count ?? 0;
        const reward = enabled[5] && offers(p).length,
          mission = enabled[2] && tasks(p).length;
        const show = stage || mission || reward || (p.kind === 'music' && (camera.k > 1.3 || enabled[4]));
        if (!show && (compact || p.y > 0.94 || p.y < 0.14) && camera.k < 1.6) return null;
        const Icon = reward
          ? Gift
          : mission
            ? Flag
            : stage
              ? Music2
              : p.kind === 'medical'
                ? Cross
                : p.kind === 'food'
                  ? Utensils
                  : MapPin;
        const line = reward
          ? reward + ' offers'
          : mission
            ? tasks(p).reduce((a, t) => a + t.submissions, 0) + ' / ' + tasks(p).reduce((a, t) => a + t.completions, 0)
            : enabled[3]
              ? count >= 2
                ? 'Multiple angles'
                : count
                  ? 'Single view'
                  : 'No coverage'
              : enabled[4]
                ? (coverage(p)?.contributors ?? 0) + ' contributors'
                : count
                  ? count + ' recordings'
                  : shows(p).length
                    ? 'Scheduled'
                    : 'No recordings';
        return (
          <button
            key={p.id}
            style={pos(p.x, p.y)}
            data-edge={p.x > 0.84 ? 'east' : p.x < 0.12 ? 'west' : undefined}
            className={
              'marker ' + (show ? 'stage' : 'spot') + (selected === p.id || count || reward || mission ? ' lit' : '')
            }
            title={p.name + ' · ' + line}
            aria-label={p.name}
            onClick={() => {
              inspect(undefined);
              choose(p.id);
              if (compact) toggle(false);
            }}
          >
            <Icon size={show ? 18 : 14} />
            {!!show && (
              <div>
                <b>{p.name}</b>
                <small>{line}</small>
              </div>
            )}
          </button>
        );
      })}
      <div className="venue-top row split">
        <h2>
          <MapPin size={20} />
          Festival Command Map
        </h2>
        <div className="row">
          <span className="map-badge">{data.kpis.approved.value} approved</span>
          <button title="Fullscreen" onClick={() => expand(!expanded)}>
            {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
          </button>
        </div>
      </div>
      <div className="layer-list">
        <button className="flat" onClick={() => toggle(!visible)} aria-expanded={visible}>
          <Layers size={15} />
          Layers
        </button>
        {visible &&
          layers.map(([name, Icon], i) => (
            <button
              key={name}
              aria-pressed={enabled[i]}
              onClick={() => enable(enabled.map((v, j) => (j === i ? !v : v)))}
            >
              <Icon size={17} />
              {name}
              <i>{enabled[i] && <Check size={12} color="#101508" />}</i>
            </button>
          ))}
        {visible && enabled[1] && <small>Unavailable · no measured engagement. Not a safety signal.</small>}
        {visible && !!named.length && <small>No pin for {named.join(', ')}</small>}
        {visible && enabled[2] && !data.tasks.length && <small>No assigned missions.</small>}
        {visible && enabled[5] && !data.inventory.some((r) => r.active) && <small>No active offers.</small>}
      </div>
      <div className="tools">
        <button title="Zoom in" onClick={() => zoom(1.3)}>
          <Plus size={17} />
        </button>
        <button title="Zoom out" onClick={() => zoom(1 / 1.3)}>
          <Minus size={17} />
        </button>
        <button
          title="Reset camera"
          onClick={() => {
            set(initial);
            choose(undefined);
            inspect(undefined);
          }}
        >
          <Navigation size={16} />
        </button>
      </div>
      <div className="legend" title="Heat shows recording density, never the number of people.">
        {enabled[0] && <i />}
        {!heat.length && enabled[0] ? 'No recordings in range' : labels[enabled.lastIndexOf(true)] || 'Venue plan'}
      </div>
      {full && (
        <select
          aria-label="Select zone"
          value={selected ?? ''}
          onChange={(e) => {
            inspect(undefined);
            choose(e.target.value);
          }}
        >
          <option value="">All locations</option>
          {sites.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      {(focus || recording) && (
        <div className="site-details stack">
          <div className="row split">
            <h2>{focus?.name ?? 'Recording cluster'}</h2>
            <button
              aria-label="Close location"
              onClick={() => {
                choose(undefined);
                inspect(undefined);
              }}
            >
              <X size={14} />
            </button>
          </div>
          {recording && <b>{recording.total} in this cluster</b>}
          {focus && (
            <>
              <p>
                {coverage(focus)?.count ?? 0} {focus.kind === 'stage' ? 'stage' : 'nearby'} recordings ·{' '}
                {coverage(focus)?.contributors ?? 0} contributors
              </p>
              {shows(focus).map((s) => (
                <button key={s.id} onClick={() => nav('library', { performance: s.id })}>
                  {when(s.startsAt, edition.timezone, true)} · {s.artist} ·{' '}
                  {data.performances.find((g) => g.name === s.id)?.count ?? 0} videos
                </button>
              ))}
              {tasks(focus).map((t) => (
                <button key={t.id} onClick={() => nav('missions', { task: t.id })}>
                  {t.title} · {t.successful}/{t.participants} verified
                </button>
              ))}
              {!tasks(focus).length && <small>No assigned missions</small>}
              {offers(focus).map((r) => (
                <button onClick={() => nav('store')} key={r.id}>
                  {r.title} · {r.remaining} left
                </button>
              ))}
              {coverage(focus) && (
                <button
                  className="primary"
                  onClick={() => nav('library', focus.kind === 'stage' ? { stage: focus.id } : { zone: focus.id })}
                >
                  View recordings
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
