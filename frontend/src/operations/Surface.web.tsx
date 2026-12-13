import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, router } from 'expo-router';
import {
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronDown,
  Flag,
  Gift,
  Handshake,
  House,
  MapPin,
  Menu,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings2,
  SquarePlay,
  Users,
  WandSparkles,
} from 'lucide-react-native';
import type { Profile } from '../../../contract/types';
import type { Catalog, Filters, Snapshot } from '../../../contract/operations';
import { Wordmark } from '../components/UI';
import { signOut } from '../player/account';
import { OrganizerAccess } from './OrganizerAccess';
import { Context, Dialog, Waiting, fmt, instant, nav, useDesk, useRead, wall, when } from './desk';
import './workspace.css';
import { Overview, Activity } from './Overview';
import { Venue } from './Venue';
import { Library } from './Library';
import { Missions, Store } from './Manage';
import { Program, Sponsors, Community, Preferences, Analytics } from './Sections';

const links = [
  ['overview', 'Overview', House, 'Festival Command Center — Real-time insights, content and operations.'],
  ['map', 'Festival Map', MapPin, 'Explore your site and recording coverage.'],
  ['library', 'Content Library', SquarePlay, 'Review recordings and manage their visibility.'],
  ['missions', 'Missions', Flag, 'Schedule objectives and review submissions.'],
  ['store', 'Rewards Store', Gift, 'Manage offers, inventory and voucher usage.'],
  ['program', 'Artists & Stages', Music2, 'Venue locations and performance schedule.'],
  ['studio', 'Content Studio', WandSparkles, 'Curate highlights from approved footage.'],
  ['community', 'Community', Users, 'Participation and account moderation.'],
  ['analytics', 'Analytics', ChartNoAxesColumn, 'Recording coverage and participation.'],
  ['sponsors', 'Sponsors', Handshake, 'Campaigns, contributions and redemptions.'],
  ['settings', 'Settings', Settings2, 'Account, festival and operator preferences.'],
] as const;
const intervals: Record<string, string> = {
  all: 'All activity',
  day: 'Last 24 hours',
  week: 'Last 7 days',
  festival: 'Festival dates',
  custom: 'Custom range',
};
const sectionOf = (path: string) => path.split('/')[2] || 'overview';

export function Workspace({ user, children }: { user: Profile; children: ReactNode }) {
  const [collapsed, collapse] = useState(false),
    [mobile, drawer] = useState(false);
  const [menu, open] = useState('');
  const [filters, set] = useState<Filters>({ event: 'current', range: 'all' });
  const [tick, increment] = useState(0);
  const [alerts, toggle] = useState(true);
  const page = sectionOf(usePathname());
  const selected = page === 'rewards' ? 'store' : ['diagnostics', 'inference'].includes(page) ? 'settings' : page;
  const [, title, , subtitle] = links.find((l) => l[0] === selected) ?? links[0];
  const catalog = useRead<Catalog>('catalog');
  const event = catalog.data?.editions.find((e) => e.id === filters.event);
  const report = useRead<Snapshot>('snapshot', filters, tick, !!event);
  const data = report.data;
  const refresh = () => increment((t) => t + 1);
  const scroll = useRef<HTMLElement>(null);
  useEffect(() => {
    drawer(false);
    open('');
    scroll.current?.scrollTo(0, 0);
  }, [page, filters]);
  useEffect(() => {
    const poll = () => {
      if (!document.hidden) refresh();
    };
    const id = setInterval(poll, 45000);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', poll);
    };
  }, []);
  if (user.role === 'user' && catalog.forbidden) return <OrganizerAccess username={user.username} />;
  if (!event || !data || !catalog.data)
    return (
      <div className="ops loading">
        <Waiting {...(!catalog.data ? catalog : report)} />
        {report.error && <button onClick={() => set({ event: 'current', range: 'all' })}>Reset filters</button>}
      </div>
    );
  const tz = event.timezone,
    current = Date.parse(data.eventTime);
  const start = Date.parse(event.startsAt),
    end = Date.parse(event.endsAt);
  const status = report.error
    ? 'Offline'
    : event.readOnly
      ? 'Archive'
      : catalog.data.demo
        ? 'Demo'
        : current > end
          ? 'Replay'
          : current < start
            ? 'Upcoming'
            : 'In progress';
  const date = (v: string) => new Date(v).toLocaleDateString('en-GB', { timeZone: tz, day: 'numeric', month: 'short' });
  const period = date(event.startsAt) + ' – ' + date(event.endsAt);
  const eventLabel = (
    <>
      <span className="crest">
        {event.name
          .split(' ')
          .map((s) => s[0])
          .slice(0, 2)
          .join('')}
      </span>
      <div>
        <b>{event.name}</b>
        <small>
          {period}
          {event.readOnly ? '' : ' · Costinești'}
        </small>
      </div>
      <ChevronDown size={17} />
    </>
  );
  const badges: Record<string, number> = {
    library: data.kpis.uploads.value ?? 0,
    missions: data.tasks.reduce((n, t) => n + t.pending, 0),
  };
  const canEdit = user.role === 'admin' && !event.readOnly;
  const editRestricted = event.readOnly && ['inference', 'rewards', 'diagnostics'].includes(page);
  return (
    <Context.Provider
      value={{
        user,
        catalog: catalog.data,
        edition: event,
        filters,
        data,
        refresh,
        canEdit,
        revision: tick,
        alerts,
        toggleAlerts: () => toggle(!alerts),
      }}
    >
      <div className={'ops' + (collapsed ? ' mini' : '') + (mobile ? ' opened' : '')}>
        {mobile && <button className="scrim" onClick={() => drawer(false)} aria-label="Close navigation" />}
        <aside>
          <div className="brand">
            <div>
              <Wordmark textOnly />
              <p>{user.role === 'user' ? 'Local preview · Read only' : 'Organizer Dashboard'}</p>
            </div>
            <button
              className="flat"
              title="Toggle sidebar"
              onClick={() => {
                collapse(!collapsed);
                drawer(false);
              }}
            >
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={18} />}
            </button>
          </div>
          <nav>
            {links.map(([key, label, Icon]) => (
              <button
                key={key}
                title={label}
                aria-current={key === selected ? 'page' : undefined}
                onClick={() => {
                  drawer(false);
                  nav(key);
                }}
              >
                <Icon size={19} strokeWidth={1.7} />
                <span>{label}</span>
                {!!badges[key] && <em>{fmt(badges[key])}</em>}
              </button>
            ))}
          </nav>
          <footer>
            <button
              className="event"
              onClick={() => {
                drawer(false);
                open('event');
              }}
            >
              {data.latest.find((v) => v.thumb)?.thumb ? (
                <img alt="" src={data.latest.find((v) => v.thumb)!.thumb!} />
              ) : (
                <CalendarDays size={20} />
              )}
              <div>
                <b>{event.name}</b>
                <small>{period}</small>
              </div>
              <ChevronDown size={16} />
            </button>
            <div className="row split">
              <span className="signal">{status} event</span>
              <small>{when(data.eventTime, tz)}</small>
            </div>
            <progress
              aria-label="Festival elapsed"
              max={1}
              value={Math.max(0, Math.min(1, (current - start) / (end - start)))}
            />
          </footer>
        </aside>
        <div className="working">
          <header>
            <button
              className="flat hamburger"
              onClick={() => {
                collapse(false);
                drawer(true);
              }}
              aria-label="Open navigation"
            >
              <Menu size={21} />
            </button>
            <div className="heading">
              <h1>{title}</h1>
              <p>{subtitle}</p>
            </div>
            <button className="event" onClick={() => open('event')}>
              {eventLabel}
            </button>
            <button
              className="time"
              aria-label="Reporting period"
              title={intervals[filters.range] + ' · ' + when(data.start, tz) + ' – ' + when(data.end, tz)}
              onClick={() => open('time')}
            >
              <span className="signal">{status}</span>
              <span>{filters.range === 'all' ? when(data.eventTime, tz) : intervals[filters.range]}</span>
              <ChevronDown size={13} />
            </button>
            <button className="flat reload" title={'Refresh · updated ' + when(data.updated, tz)} onClick={refresh}>
              <RefreshCw size={16} />
              <small>{when(data.updated, tz, true)}</small>
            </button>
            <button className="flat bell" aria-label="Notifications" onClick={() => open('alerts')}>
              <Bell size={22} />
              {alerts && !!data.stream.length && <i />}
            </button>
            <button className="avatar" aria-label="Organizer account" onClick={() => open('account')}>
              {user.name
                .split(' ')
                .map((s) => s[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </button>
          </header>
          <main ref={scroll}>
            {report.error && <Waiting error={report.error} retry={report.retry} />}
            {editRestricted ? <p>Choose the current festival to manage these settings.</p> : children}
          </main>
        </div>
        {menu && (
          <Dialog
            close={() => open('')}
            title={
              menu === 'event'
                ? 'Select festival'
                : menu === 'account'
                  ? user.name
                  : menu === 'time'
                    ? 'Reporting period'
                    : 'Notifications'
            }
          >
            {menu === 'event' &&
              catalog.data.editions.map((e) => (
                <button
                  className={event.id === e.id ? 'primary' : ''}
                  key={e.id}
                  onClick={() => {
                    set({ event: e.id, range: 'all' });
                    open('');
                  }}
                >
                  {e.name} · {e.readOnly ? 'Archive' : e.timezone}
                </button>
              ))}
            {menu === 'time' && (
              <Period
                apply={(v) => {
                  open('');
                  set(v);
                }}
              />
            )}
            {menu === 'account' && (
              <>
                <p>
                  {user.role} · @{user.username}
                </p>
                <button onClick={() => router.navigate('/profile')}>Profile and security</button>
                <button onClick={() => router.navigate('/map')}>Attendee app</button>
                <button onClick={() => void signOut()}>Sign out</button>
              </>
            )}
            {menu === 'alerts' && (
              <div onClick={() => open('')}>
                <Activity expanded />
              </div>
            )}
          </Dialog>
        )}
      </div>
    </Context.Provider>
  );
}
function Period({ apply }: { apply: (f: Filters) => void }) {
  const {
    filters,
    data,
    edition: { timezone: tz },
  } = useDesk();
  const [error, warn] = useState('');
  return (
    <>
      <p>
        {tz} · Uploads use the date Crowdly received them. Performances use festival time. Choose All activity to
        include later imports.
      </p>
      <div className="row wrap">
        {Object.keys(intervals)
          .slice(0, 4)
          .map((range) => (
            <button
              key={range}
              className={filters.range === range ? 'primary' : ''}
              onClick={() => apply({ event: filters.event, range })}
            >
              {intervals[range]}
            </button>
          ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const since = instant(String(f.get('start')), tz),
              until = instant(String(f.get('end')), tz);
            if (since >= until) throw Error('Choose an end after the start.');
            apply({ event: filters.event, range: 'custom', since, until });
          } catch (err) {
            warn(String(err));
          }
        }}
      >
        <label>
          From
          <input type="datetime-local" name="start" defaultValue={wall(data.start, tz)} required />
        </label>
        <label>
          Until
          <input type="datetime-local" name="end" defaultValue={wall(data.end, tz)} required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary">Apply range</button>
      </form>
    </>
  );
}
export default function Surface() {
  switch (sectionOf(usePathname())) {
    case 'overview':
      return <Overview />;
    case 'map':
      return <Venue full />;
    case 'library':
      return <Library />;
    case 'missions':
      return <Missions />;
    case 'store':
      return <Store />;
    case 'studio':
      return <Library studio />;
    case 'program':
      return <Program />;
    case 'sponsors':
      return <Sponsors />;
    case 'community':
      return <Community />;
    case 'analytics':
      return <Analytics />;
    case 'settings':
      return <Preferences />;
    default:
      return <button onClick={() => nav('overview')}>Return to overview</button>;
  }
}
