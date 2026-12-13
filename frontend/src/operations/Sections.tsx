import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import type { Attendee, Campaign, History, Page, Place } from '../../../contract/operations';
import type { Performance } from '../../../contract/types';
import { Blank, Dialog, Numbers, Pages, Waiting, fmt, nav, rate, useDesk, useList, useWrite, when } from './desk';
import { dates, ScheduleFields } from './Manage';
import { Charts } from './Overview';

// Development demo (EXPO_PUBLIC_ORGANIZER_OPEN=1): the inference tools open without an account.
const OPEN = process.env.EXPO_PUBLIC_ORGANIZER_OPEN === '1';

type Editing = { category: 'performance'; show?: Performance } | { category: 'stage' | 'place'; site?: Place };
function ProgramEditor({ edit, close }: { edit: Editing; close: () => void }) {
  const { data, edition } = useDesk();
  const write = useWrite();
  const show = edit.category === 'performance' ? edit.show : undefined;
  const place = edit.category !== 'performance' ? edit.site : undefined;
  return (
    <Dialog
      title={edit.category === 'performance' ? 'Performance' : edit.category === 'stage' ? 'Stage' : 'Festival zone'}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          try {
            const body =
              edit.category === 'performance'
                ? {
                    id: show?.id,
                    artist: form.get('artist'),
                    stageId: form.get('stageId'),
                    ...dates(form, edition.timezone),
                  }
                : {
                    id: place?.id,
                    name: form.get('name'),
                    x: Number(form.get('x')),
                    y: Number(form.get('y')),
                    kind: form.get('kind') ?? 'other',
                  };
            void write.save('program', { category: edit.category, ...body }, 'Saved', close);
          } catch (err) {
            write.show(String(err));
          }
        }}
      >
        {edit.category === 'performance' ? (
          <>
            <label>
              Artist
              <input name="artist" required defaultValue={show?.artist} readOnly={!!show?.setlist.length} />
            </label>
            {!!show?.setlist.length && (
              <small>Artist linked to {show.setlist.length} reference tracks. Existing credits are preserved.</small>
            )}
            <label>
              Stage
              <select name="stageId" required defaultValue={show?.stageId}>
                {data.sites
                  .filter((s) => s.kind === 'stage')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <ScheduleFields start={show?.startsAt} end={show?.endsAt} />
          </>
        ) : (
          <>
            <label>
              Name
              <input name="name" required defaultValue={place?.name} />
            </label>
            {edit.category === 'place' && (
              <label>
                Zone type
                <select name="kind" defaultValue={place?.kind ?? 'other'}>
                  {['sponsor', 'food', 'entrance', 'vip', 'other'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            )}
            <p>Use verified plan coordinates between 0 and 1, measured from the top left.</p>
            <div className="pair">
              {(['x', 'y'] as const).map((k) => (
                <label key={k}>
                  {k.toUpperCase()}
                  <input name={k} type="number" step="any" min={0} max={1} required defaultValue={place?.[k]} />
                </label>
              ))}
            </div>
          </>
        )}
        {write.feedback}
        <button className="primary" disabled={write.busy}>
          Save changes
        </button>
      </form>
    </Dialog>
  );
}
export function Program() {
  const { data, canEdit, edition } = useDesk();
  const [editing, edit] = useState<Editing>();
  const [selected, choose] = useState('');
  const [search, find] = useState('');
  if (edition.readOnly) return <Blank>There is no verified schedule for this archive.</Blank>;
  const site = data.sites.find((s) => s.id === selected);
  const items = data.shows.filter(
    (s) => (!selected || s.stageId === selected) && s.artist.toLowerCase().includes(search.toLowerCase())
  );
  return (
    <div className="stack">
      <div className="row split wrap">
        <h2>Stages & zones</h2>
        {canEdit && (
          <div className="row wrap">
            <button onClick={() => edit({ category: 'stage' })}>+ Stage</button>
            <button onClick={() => edit({ category: 'place' })}>+ Zone</button>
            <button className="primary" onClick={() => edit({ category: 'performance' })}>
              + Performance
            </button>
          </div>
        )}
      </div>
      <div className="row wrap">
        <button className={!site ? 'primary' : ''} onClick={() => choose('')}>
          All sites
        </button>
        {data.sites.map((s) => (
          <button key={s.id} className={s === site ? 'primary' : ''} onClick={() => choose(s.id)}>
            {s.name}
          </button>
        ))}
      </div>
      {site && (
        <div className="box stack">
          <div className="row split">
            <h2>
              {site.name} · {site.kind}
            </h2>
            <div className="row">
              <button onClick={() => nav('map', { site: site.id })}>Locate</button>
              {canEdit && (
                <button onClick={() => edit({ category: site.kind === 'stage' ? 'stage' : 'place', site })}>
                  Edit location
                </button>
              )}
            </div>
          </div>
          <p>
            Plan coordinates {site.x}, {site.y} · {data.zones.find((g) => g.site === site.id)?.count ?? 0} recordings
            nearest this location
          </p>
          <button onClick={() => nav('library', { zone: site.id })}>View nearby recordings</button>
          {data.tasks
            .filter((t) => t.site === site.id)
            .map((t) => (
              <button key={t.id} onClick={() => nav('missions', { task: t.id })}>
                {t.title} · {t.participants} participants
              </button>
            ))}
        </div>
      )}
      <div className="row split">
        <h2>Timetable · {edition.timezone}</h2>
        <input type="search" placeholder="Find artist" value={search} onChange={(e) => find(e.target.value)} />
      </div>
      {items.map((s) => (
        <div key={s.id} className="box stack">
          <div className="row split wrap">
            <h2>
              {s.artist} · {data.sites.find((p) => p.id === s.stageId)?.name}
            </h2>
            <span>
              {when(s.startsAt, edition.timezone)} – {when(s.endsAt, edition.timezone)}
            </span>
            <button onClick={() => nav('library', { performance: s.id })}>
              {data.performances.find((g) => g.name === s.id)?.count ?? 0} recordings
            </button>
            {canEdit && <button onClick={() => edit({ category: 'performance', show: s })}>Edit</button>}
          </div>
          {s.setlist.length > 0 && (
            <details>
              <summary>{s.setlist.length} songs</summary>
              {s.setlist.map((t) => (
                <p key={t.id}>
                  {when(t.startsAt, edition.timezone, true)} · {t.title}
                </p>
              ))}
            </details>
          )}
        </div>
      ))}
      {!items.length && <Blank>No performances match this selection.</Blank>}
      {editing && <ProgramEditor edit={editing} close={() => edit(undefined)} />}
    </div>
  );
}
function MemberDetail({ member, close }: { member: Attendee; close: () => void }) {
  const { canEdit, edition } = useDesk();
  const [page, go] = useState(0);
  const history = useList<Page<History>>('history', { member: member.id, offset: page * 12 });
  const write = useWrite();
  const disable = member.status === 'active';
  return (
    <Dialog title={'@' + member.username} close={close}>
      <p>
        Registered {when(member.joined, edition.timezone)} · {member.status}
      </p>
      <button onClick={() => nav('library', { contributor: member.id })}>View contributions</button>
      {!history.data ? (
        <Waiting {...history} />
      ) : (
        <>
          {history.data.rows.map((r, i) => (
            <div className="row split" key={i}>
              <small>{when(r.at, edition.timezone)}</small>
              <span>{r.label}</span>
              <b>{r.points != null ? r.points + ' pts' : ''}</b>
            </div>
          ))}
          {!history.data.count && <Blank>No activity in this period.</Blank>}
          <Pages page={page} count={history.data.count} change={go} />
        </>
      )}
      {canEdit && (
        <details>
          <summary>{disable ? 'Suspend attendee' : 'Restore suspended attendee'}</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void write.save('access', { member: member.id, disable, reason: f.get('reason') }, 'Saved', close);
            }}
          >
            <label>
              Reason
              <input name="reason" required minLength={4} />
            </label>
            <label className="check">
              <input type="checkbox" required />I understand this changes account access and revokes sessions.
            </label>
            {write.feedback}
            <button className="danger" disabled={write.busy}>
              Confirm {disable ? 'suspension' : 'restoration'}
            </button>
          </form>
        </details>
      )}
    </Dialog>
  );
}
export function Community() {
  const query = useLocalSearchParams<{ filter?: string }>();
  const [filter, change] = useState(query.filter || ''),
    [page, go] = useState(0),
    [search, find] = useState(''),
    [member, open] = useState<Attendee>();
  const { edition } = useDesk();
  const result = useList<Page<Attendee>>('people', { search, filter, offset: page * 12 });
  return (
    <div className="stack">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          find(String(new FormData(e.currentTarget).get('username')));
          go(0);
        }}
      >
        <div className="row wrap">
          <input type="search" name="username" placeholder="Search username" />
          <button>Search</button>
          <select
            aria-label="Community group"
            value={filter}
            onChange={(e) => {
              change(e.target.value);
              go(0);
            }}
          >
            <option value="">All active in period</option>
            <option value="registered">Registered</option>
            <option value="contributors">Contributors</option>
            <option value="completed">Mission winners</option>
            <option value="disabled">Suspended</option>
          </select>
        </div>
      </form>
      {result.error || !result.data ? (
        <Waiting {...result} />
      ) : (
        <>
          <div className="box table">
            <table>
              <thead>
                <tr>
                  {[
                    'Attendee',
                    'Registered',
                    'Status',
                    'Uploads',
                    'Completed',
                    'Earned',
                    'Redeemed',
                    'Spent',
                    'History',
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>@{r.username}</td>
                    <td>{when(r.joined, edition.timezone)}</td>
                    <td>{r.status}</td>
                    <td>{r.recordings}</td>
                    <td>{edition.readOnly ? '—' : r.completed}</td>
                    <td>{edition.readOnly ? '—' : r.earned}</td>
                    <td>{edition.readOnly ? '—' : r.vouchers}</td>
                    <td>{edition.readOnly ? '—' : r.spent}</td>
                    <td>
                      <button onClick={() => open(r)}>Inspect</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!result.data.count && <Blank>No attendees match this filter.</Blank>}
          <Pages page={page} count={result.data.count} change={go} />
        </>
      )}
      {member && <MemberDetail member={member} close={() => open(undefined)} />}
    </div>
  );
}
function SponsorEditor({ item, close }: { item?: Campaign; close: () => void }) {
  const { data, edition } = useDesk();
  const write = useWrite();
  return (
    <Dialog title={item ? 'Edit campaign' : 'New sponsor campaign'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            void write.save(
              'sponsors',
              {
                id: item?.id,
                name: f.get('name'),
                description: f.get('description'),
                missions: f.getAll('missions'),
                rewards: f.getAll('rewards'),
                ...dates(f, edition.timezone),
              },
              'Saved',
              close
            );
          } catch (err) {
            write.show(String(err));
          }
        }}
      >
        <label>
          Sponsor
          <input name="name" required minLength={2} defaultValue={item?.name} />
        </label>
        <label>
          Campaign brief
          <textarea name="description" defaultValue={item?.description} />
        </label>
        <ScheduleFields start={item?.startsAt} end={item?.endsAt} />
        <h3>Sponsored missions</h3>
        {data.tasks.map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" name="missions" value={t.id} defaultChecked={item?.missions.includes(t.id)} />
            {t.title}
          </label>
        ))}
        <h3>Sponsored rewards</h3>
        {data.inventory.map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" name="rewards" value={t.id} defaultChecked={item?.rewards.includes(t.id)} />
            {t.title}
          </label>
        ))}
        {write.feedback}
        <button disabled={write.busy} className="primary">
          Save campaign
        </button>
      </form>
    </Dialog>
  );
}
export function Sponsors() {
  const { data, canEdit, edition } = useDesk();
  const result = useList<{ items: Campaign[] }>('sponsors', {}, !edition.readOnly);
  const [editing, set] = useState<Campaign | null>();
  if (edition.readOnly) return <Blank>No sponsor records for archived editions.</Blank>;
  return (
    <div className="stack">
      <div className="row split">
        <h2>Campaigns</h2>
        {canEdit && (
          <button className="primary" onClick={() => set(null)}>
            + Sponsor
          </button>
        )}
      </div>
      <p>Activity is counted inside both the campaign window and the reporting period.</p>
      {!result.data ? (
        <Waiting {...result} />
      ) : !result.data.items.length ? (
        <Blank>No sponsor campaigns.</Blank>
      ) : (
        result.data.items.map((s) => (
          <article key={s.id} className="box stack">
            <div className="row split">
              <h2>{s.name}</h2>
              {canEdit && <button onClick={() => set(s)}>Edit campaign</button>}
            </div>
            <p>
              {s.description} · {when(s.startsAt, edition.timezone)} – {when(s.endsAt, edition.timezone)} ·{' '}
              {Date.parse(data.updated) < Date.parse(s.startsAt)
                ? 'Scheduled'
                : Date.parse(data.updated) < Date.parse(s.endsAt)
                  ? 'Active'
                  : 'Ended'}
            </p>
            <Numbers
              values={{
                Participants: s.participants,
                Recordings: s.recordings,
                Completions: s.completions,
                Redemptions: s.redemptions,
              }}
            />
            <div className="row wrap">
              {data.tasks
                .filter((t) => s.missions.includes(t.id))
                .map((t) => (
                  <button key={t.id} onClick={() => nav('library', { mission: t.id })}>
                    {t.title} · Content
                  </button>
                ))}
              {data.inventory
                .filter((r) => s.rewards.includes(r.id))
                .map((r) => (
                  <button key={r.id} onClick={() => nav('store')}>
                    {r.title}
                  </button>
                ))}
            </div>
          </article>
        ))
      )}
      {editing !== undefined && <SponsorEditor item={editing ?? undefined} close={() => set(undefined)} />}
    </div>
  );
}
export function Analytics() {
  const { data, edition } = useDesk();
  const k = data.kpis;
  return (
    <div className="stack">
      <Numbers
        values={{
          Contributors: k.contributors.value,
          Uploads: k.uploads.value,
          'Approval rate': rate(k.approved.value ?? 0, k.uploads.value ?? 0),
          Participations: edition.readOnly ? null : data.attempts,
          'Completion rate': rate(data.successful, data.attempts),
          'Vouchers used': rate(data.issuedUsed, k.redeemed.value ?? 0),
        }}
      />
      <p>
        Approval uses uploads in the period. Completion uses mission starts in the period. Voucher usage counts issued
        vouchers subsequently used.
      </p>
      {!!data.undated && (
        <div className="notice">
          {data.undated} legacy claims have no completion timestamp and are excluded from dated totals.
        </div>
      )}
      <Charts />
      <div className="tiles">
        {[
          { title: 'Contribution frequency', rows: data.frequency },
          {
            title: 'Approved by stage',
            rows: data.sites
              .filter((s) => s.kind === 'stage')
              .map((s) => ({ name: s.name, count: data.coverage.find((c) => c.site === s.id)?.count ?? 0 })),
          },
          {
            title: 'Performance comparison',
            rows: data.shows.map((s) => ({
              name: s.artist + ' · ' + when(s.startsAt, edition.timezone, true),
              count: data.performances.find((c) => c.name === s.id)?.count ?? 0,
            })),
          },
        ].map(({ title, rows }) => (
          <article className="box stack" key={title}>
            <h2>{title}</h2>
            {rows.map((r, i) => (
              <div key={i} className="row split">
                {r.name}
                <b>{fmt(r.count)}</b>
              </div>
            ))}
            {!rows.length && <Blank>Insufficient data.</Blank>}
          </article>
        ))}
      </div>
      <div className="box stack">
        <h2>Voucher issues by interval</h2>
        {edition.readOnly ? (
          <Blank>Unavailable in archive.</Blank>
        ) : (
          <div className="row wrap">
            {k.redeemed.bins.map((n, i) => (
              <span className="tag" key={i}>
                {when(
                  new Date(
                    Date.parse(data.start) + ((Date.parse(data.end) - Date.parse(data.start)) * i) / 12
                  ).toISOString(),
                  edition.timezone
                )}{' '}
                · {n}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
export function Preferences() {
  const { user, catalog, edition, canEdit, alerts, toggleAlerts } = useDesk();
  const staff = useList<{ items: { username: string; role: string; store: string; enrolled: boolean }[] }>(
    'staff',
    {},
    canEdit
  );
  return (
    <div className="stack">
      <div className="box stack">
        <h2>{edition.name}</h2>
        <p>
          {when(edition.startsAt, edition.timezone)} – {when(edition.endsAt, edition.timezone)} · {edition.timezone}
        </p>
        <div className="row wrap">
          <button onClick={() => nav('program')}>Venue and timetable</button>
          <button onClick={() => router.navigate('/profile')}>Account security · @{user.username}</button>
        </div>
        <label className="check">
          <input type="checkbox" checked={alerts} onChange={toggleAlerts} />
          Activity badge in this workspace
        </label>
      </div>
      {canEdit && (
        <article className="box stack">
          <h2>Team access</h2>
          {!staff.data ? (
            <Waiting {...staff} />
          ) : (
            staff.data.items.map((v) => (
              <div key={v.username} className="row split">
                <b>@{v.username}</b>
                <span>
                  {v.role} · Store {v.store} · MFA {v.enrolled ? 'enrolled' : 'not enrolled'}
                </span>
              </div>
            ))
          )}
          <p>
            Role changes require an approved migration and authenticator enrollment. Store permissions use the operator
            allowlist.
          </p>
        </article>
      )}
      {!edition.readOnly && (user.role !== 'user' || OPEN) && (
        <article className="box stack">
          <h2>Processing and moderation</h2>
          <p>{catalog.vision ? 'Classifier configured' : 'Classifier unavailable · no inference service configured'}</p>
          <div className="row wrap">
            {user.role !== 'user' && <button onClick={() => nav('diagnostics')}>Processing diagnostics</button>}
            {(canEdit || OPEN) && catalog.vision && <button onClick={() => nav('inference')}>Inference tools</button>}
          </div>
        </article>
      )}
    </div>
  );
}
