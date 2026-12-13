import {
  ChartColumnIncreasing,
  ChartPie,
  CheckCircle2,
  Clapperboard,
  Ellipsis,
  Flag,
  Gift,
  MapPinned,
  Radio,
  Users,
  Video,
  Zap,
} from 'lucide-react-native';
import type { Indicator, Series } from '../../../contract/operations';
import { Blank, elapsed, fmt, lime, nav, rate, useDesk, violet, when } from './desk';
import { Venue } from './Venue';
import './overview.css';

const metrics = [
  [
    'registered',
    'Registered Users',
    Users,
    'community',
    'Attendees registered in this period, excluding deleted accounts.',
    '#f5f5f5',
  ],
  ['contributors', 'Active Contributors', Zap, 'community', 'Distinct uploaders in this period.', lime],
  [
    'uploads',
    'Videos Uploaded',
    Video,
    'library',
    'Recordings received, including those processing or rejected.',
    violet,
  ],
  [
    'approved',
    'Approved Content',
    CheckCircle2,
    'library',
    'Uploads from this period with a current license and an approved preview.',
    lime,
  ],
  [
    'completed',
    'Missions Completed',
    Flag,
    'missions',
    'Verified challenge and mission completions by decision date.',
    violet,
  ],
  ['redeemed', 'Rewards Redeemed', Gift, 'store', 'Points exchanged for vouchers, counted when issued.', '#ffad54'],
] as const;
function Trend({ series }: { series: Series }) {
  const { value, previous } = series;
  const percent = value != null && previous ? ((value - previous) / previous) * 100 : null;
  return (
    <div className="trend" title={'Previous equivalent period · ' + fmt(previous)}>
      <b className={percent == null ? 'subtle' : percent < 0 ? 'negative' : 'accent'}>
        {percent == null ? '—' : (percent > 0 ? '+' : '') + percent.toFixed(1) + '%'}
      </b>
      <small>{percent == null ? 'No baseline' : 'vs. prior period'}</small>
    </div>
  );
}
function Spark({ values, id, tint }: { values: number[]; id: string; tint: string }) {
  if (!values.length) return null;
  const y = values.map((n) => 29 - (25 * n) / Math.max(...values, 1));
  const d = y
    .slice(1)
    .reduce(
      (s, p, i) => s + ' C' + (i * 7 + 3.5) + ' ' + y[i] + ' ' + (i * 7 + 3.5) + ' ' + p + ' ' + (i * 7 + 7) + ' ' + p,
      'M0 ' + y[0]
    );
  return (
    <svg className="spark" viewBox="0 0 77 35" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop stopColor={tint} stopOpacity=".25" />
          <stop offset="100%" stopColor={tint} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + ' L77 35 L0 35 Z'} fill={'url(#' + id + ')'} />
      <path d={d} fill="none" stroke={tint} strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}
function Metric({ spec: [id, title, Icon, page, definition, tint] }: { spec: (typeof metrics)[number] }) {
  const { data } = useDesk();
  const series = data.kpis[id];
  const query: Partial<Record<Indicator, Record<string, string>>> = {
    contributors: { filter: 'contributors' },
    registered: { filter: 'registered' },
    approved: { status: 'approved' },
  };
  return (
    <button
      className="metric box"
      title={definition + (id === 'completed' && data.undated ? ' Older undated claims excluded.' : '')}
      aria-label={title + ' · ' + fmt(series.value)}
      onClick={() => nav(page, query[id])}
    >
      <Icon
        color={tint}
        size={20}
        fill={id === 'registered' ? 'none' : tint}
        stroke={id === 'approved' ? '#161c0a' : tint}
      />
      <div>
        <div className="metric-title">{title}</div>
        <strong>{fmt(series.value)}</strong>
        <Trend series={series} />
      </div>
      <Spark values={series.bins} id={id} tint={tint === violet ? violet : lime} />
    </button>
  );
}
export function Activity({ expanded = false }: { expanded?: boolean }) {
  const { data, edition } = useDesk();
  return (
    <div className="events">
      {data.stream.length ? (
        data.stream.slice(0, expanded ? 20 : 4).map((e, i) => (
          <button
            className="flat"
            key={i}
            title={e.detail + ' · ' + when(e.at, edition.timezone)}
            onClick={() => nav(e.page)}
          >
            <i style={{ color: e.page === 'library' ? violet : lime }} />
            <span>
              {e.label} <small>· {e.detail}</small>
            </span>
            <small>{when(e.at, edition.timezone, Date.parse(data.updated) - Date.parse(e.at) < 86400000)}</small>
          </button>
        ))
      ) : (
        <Blank>No activity in this period.</Blank>
      )}
    </div>
  );
}
function Rail() {
  const { data, edition } = useDesk();
  return (
    <div className="feed">
      <article className="box">
        <h2>
          <Radio size={20} />
          Live Activity
        </h2>
        <Activity />
      </article>
      <article className="box">
        <div className="row split">
          <h2>
            <Clapperboard size={17} />
            Latest Content
          </h2>
          <button className="flat" onClick={() => nav('library')}>
            View All →
          </button>
        </div>
        <div className="latest">
          {data.latest.length ? (
            data.latest.map((v) => (
              <button
                className="flat"
                key={v.id}
                title={when(v.uploaded, edition.timezone) + ' · ' + (v.moderated || v.reason || v.status)}
                onClick={() => nav('library', { video: v.id })}
              >
                <div className="still">
                  {v.thumb ? <img src={v.thumb} alt="" /> : <Clapperboard size={18} />}
                  <span>{elapsed(v.duration)}</span>
                </div>
                <div>
                  <b>
                    {v.artist ?? v.zone ?? '@' + v.author}
                    {v.stage ? ' – ' + v.stage : ''}
                  </b>
                  <div className="row">
                    <span className={'tag ' + (v.downloadable ? 'success' : '')}>
                      {v.downloadable ? 'Approved' : v.status === 'accepted' ? 'Restricted' : v.status}
                    </span>
                    <small>{when(v.uploaded, edition.timezone, true)}</small>
                  </div>
                </div>
                <Ellipsis size={15} />
              </button>
            ))
          ) : (
            <Blank>No uploads in this period.</Blank>
          )}
        </div>
      </article>
    </div>
  );
}
const shades = [lime, '#b955fa', '#f673be', '#9c9aa8'];
export function Charts() {
  const { data, edition } = useDesk();
  const uploads = data.kpis.uploads,
    missions = data.kpis.completed;
  const max = Math.max(1, ...uploads.bins);
  const stamp = (n: number) =>
    when(
      new Date(Date.parse(data.start) + ((Date.parse(data.end) - Date.parse(data.start)) * n) / 12).toISOString(),
      edition.timezone,
      Date.parse(data.end) - Date.parse(data.start) <= 86400000
    );
  const zones = data.zones.slice(0, 5);
  let edge = 0;
  const stops = data.categories.map((cat, i) => {
    const start = edge;
    edge += (cat.count / (missions.value || 1)) * 360;
    return shades[i] + ' ' + start + 'deg ' + edge + 'deg';
  });
  return (
    <div className="plots">
      <article className="box" title="All uploads by receipt time, in twelve equal intervals">
        <div className="row split">
          <h2>
            <ChartColumnIncreasing size={17} />
            Content Uploads
          </h2>
          <b>{fmt(uploads.value)}</b>
        </div>
        <div className="bars">
          <div className="axis">
            <small>{fmt(max)}</small>
            <small>{max > 1 ? fmt(Math.round(max / 2)) : ''}</small>
            <small>0</small>
          </div>
          {uploads.bins.map((n, i) => (
            <button
              key={i}
              className="flat"
              title={stamp(i) + ' – ' + stamp(i + 1) + ' · ' + n + ' uploads'}
              aria-label={stamp(i) + ' · ' + n + ' uploads'}
              onClick={() => nav('library')}
            >
              {n > 0 && <i style={{ height: (n / max) * 100 + '%' }} />}
              {!(i % 3) && <small>{stamp(i)}</small>}
            </button>
          ))}
        </div>
      </article>
      <article className="box" title="Verified completions by mission type">
        <h2>
          <ChartPie size={17} />
          Mission Performance
        </h2>
        <div className="ring-row">
          <div
            className="ring"
            role="img"
            aria-label={fmt(missions.value) + ' missions completed'}
            style={{ background: stops.length ? 'conic-gradient(' + stops.join(',') + ')' : '#303139' }}
          >
            <div>
              <strong>{fmt(missions.value)}</strong>
              <small>Completed</small>
            </div>
          </div>
          <div>
            {data.categories.length ? (
              data.categories.map((c, i) => (
                <button
                  key={c.name}
                  className="flat row"
                  onClick={() => nav('missions')}
                  title={c.name + ' · ' + fmt(c.count) + ' verified'}
                >
                  <i style={{ color: shades[i] }} />
                  {c.name}
                  <span>{rate(c.count, missions.value ?? 0)}</span>
                </button>
              ))
            ) : (
              <Blank>
                {missions.value == null
                  ? 'Unavailable for archives'
                  : data.undated
                    ? 'Completion dates unavailable'
                    : 'No verified missions yet'}
              </Blank>
            )}
          </div>
        </div>
      </article>
      <article
        className="box"
        title="Share of approved recordings by nearest mapped location, based on the recording pin"
      >
        <h2>
          <MapPinned size={17} />
          Top Content Zones
        </h2>
        <div className="zone-bars">
          {zones.length ? (
            zones.map((z) => {
              const name = data.sites.find((s) => s.id === z.site)?.name ?? z.site;
              return (
                <button
                  key={z.site}
                  title={name + ' · ' + z.count + ' recordings'}
                  className="flat"
                  onClick={() => nav('library', { zone: z.site })}
                >
                  <span>{name}</span>
                  <progress max={data.kpis.approved.value || 1} value={z.count} />
                  <span>{rate(z.count, data.kpis.approved.value ?? 0)}</span>
                </button>
              );
            })
          ) : (
            <Blank>No located recordings.</Blank>
          )}
        </div>
      </article>
    </div>
  );
}
export function Overview() {
  return (
    <div className="overview">
      <div className="indicators">
        {metrics.map((spec) => (
          <Metric key={spec[0]} spec={spec} />
        ))}
      </div>
      <div className="focus">
        <Venue />
        <Rail />
      </div>
      <Charts />
    </div>
  );
}
