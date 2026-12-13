import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import type { Page, Receipt, Review, Task } from '../../../contract/operations';
import { categories } from '../missions/store/model';
import {
  Blank,
  Dialog,
  Numbers,
  Pages,
  Waiting,
  fmt,
  instant,
  nav,
  rate,
  useDesk,
  useList,
  useWrite,
  wall,
  when,
} from './desk';

export function ScheduleFields({ start, end }: { start?: string; end?: string }) {
  const { edition } = useDesk();
  return (
    <div className="pair">
      {[start ?? edition.startsAt, end ?? edition.endsAt].map((time, i) => (
        <label key={i}>
          {i ? 'Ends' : 'Starts'} · {edition.timezone}
          <input
            type="datetime-local"
            required
            name={i ? 'endsAt' : 'startsAt'}
            defaultValue={wall(time, edition.timezone)}
          />
        </label>
      ))}
    </div>
  );
}
export const dates = (form: FormData, tz: string) => ({
  startsAt: instant(String(form.get('startsAt')), tz),
  endsAt: instant(String(form.get('endsAt')), tz),
});
function TaskEditor({ task, close }: { task?: Task; close: () => void }) {
  const { data, edition } = useDesk();
  const write = useWrite();
  return (
    <Dialog title={task ? 'Edit mission' : 'Create mission'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            void write.save(
              'missions',
              {
                id: task?.id,
                version: task?.version,
                title: f.get('title'),
                site: f.get('site'),
                instructions: f.get('instructions'),
                points: Number(f.get('points')),
                safe: f.has('safe'),
                enabled: f.has('enabled'),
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
          Mission title
          <input name="title" defaultValue={task?.title} required minLength={3} maxLength={96} />
        </label>
        <label>
          Completion requirements
          <textarea name="instructions" defaultValue={task?.instructions} required minLength={8} maxLength={700} />
        </label>
        <div className="pair">
          <label>
            Stage or zone
            <select name="site" required defaultValue={task?.site}>
              {data.sites
                .filter((s) => !['vip', 'entrance'].includes(s.kind))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Points per completion
            <input name="points" type="number" defaultValue={task?.points ?? 0} min="0" max="500" required />
          </label>
        </div>
        <ScheduleFields start={task?.startsAt} end={task?.endsAt} />
        <small>
          Allow at least 30 minutes. Recording time and location are checked at review. One award per person.
        </small>
        <label className="check">
          <input type="checkbox" name="enabled" defaultChecked={task?.enabled} />
          Publish to attendees
        </label>
        <label className="check">
          <input type="checkbox" name="safe" required />I checked that this task avoids speed, crowding and restricted
          access.
        </label>
        {write.feedback}
        <button className="primary" disabled={write.busy}>
          Save mission
        </button>
      </form>
    </Dialog>
  );
}
function Reviews({ task, close }: { task: Task; close: () => void }) {
  const { canEdit, edition } = useDesk();
  const [page, go] = useState(0);
  const items = useList<Page<Review>>('submissions', { mission: task.id, offset: page * 12 });
  const write = useWrite();
  return (
    <Dialog title={task.title} close={close}>
      <p>
        {task.instructions} · {task.points} pts
      </p>
      {write.feedback}
      {!items.data ? (
        <Waiting {...items} />
      ) : !items.data.rows.length ? (
        <Blank>No videos submitted in this period.</Blank>
      ) : (
        items.data.rows.map((r) => (
          <div key={r.id} className="box stack">
            <div className="row split">
              <b>
                @{r.author} · {when(r.uploaded, edition.timezone)}
              </b>
              <span className="tag">{r.decision}</span>
            </div>
            {r.preview && <video controls preload="metadata" src={r.preview} />}
            {r.reason && <p>{r.reason}</p>}
            {canEdit && r.decision === 'pending' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void write.save(
                    'review',
                    { video: r.id, approved: f.get('decision') === 'yes', reason: f.get('reason') },
                    'Decision saved'
                  );
                }}
              >
                <select aria-label="Verdict" name="decision" required defaultValue="">
                  <option value="">Select decision…</option>
                  <option value="yes">Approve and award {task.points} pts</option>
                  <option value="no">Reject</option>
                </select>
                <input placeholder="Reason" name="reason" required minLength={3} maxLength={400} />
                <button className="primary" disabled={write.busy}>
                  Confirm review
                </button>
              </form>
            )}
          </div>
        ))
      )}
      {items.data && <Pages page={page} count={items.data.count} change={go} />}
    </Dialog>
  );
}
export function Missions() {
  const { data, canEdit, edition } = useDesk();
  const params = useLocalSearchParams<{ task?: string }>();
  const [editor, set] = useState<Task | null | undefined>();
  const [review, open] = useState(params.task);
  const current = data.tasks.find((m) => m.id === review);
  const now = Date.parse(data.eventTime);
  if (edition.readOnly) return <Blank>Mission history is unavailable for this archive.</Blank>;
  return (
    <div className="stack">
      <Numbers
        values={{
          'On-site assignments': data.tasks.length,
          'Participations¹': data.attempts,
          'Awaiting review': data.tasks.reduce((a, t) => a + t.pending, 0),
          'Verified completions': data.kpis.completed.value,
          'On-site points': data.tasks.reduce((a, t) => a + t.paid, 0),
        }}
      />
      <div className="row split">
        <h2>Organizer missions</h2>
        {canEdit && (
          <button className="primary" onClick={() => set(null)}>
            + Create mission
          </button>
        )}
      </div>
      {!data.tasks.length && (
        <Blank>No organizer missions. Automatic coverage missions remain available in the attendee app.</Blank>
      )}
      <div className="tiles">
        {data.tasks.map((t) => {
          const state = !t.enabled
            ? 'Disabled'
            : Date.parse(t.endsAt) <= now
              ? 'Ended'
              : Date.parse(t.startsAt) > now
                ? 'Scheduled'
                : 'Available';
          return (
            <article className="box stack" key={t.id}>
              <div className="row split">
                <h2>{t.title}</h2>
                <span className={'tag ' + (state === 'Available' ? 'success' : '')}>{state}</span>
              </div>
              <p>{t.instructions}</p>
              <small>
                {data.sites.find((p) => p.id === t.site)?.name} · {t.points} pts · {when(t.startsAt, edition.timezone)}{' '}
                – {when(t.endsAt, edition.timezone)}
              </small>
              <div className="row wrap">
                <b>{t.participants} participants</b>
                <span title="Approval rate for participants who submitted during the selected period">
                  {t.completions} verified ·{' '}
                  {t.participants ? rate(t.successful, t.participants) + ' success' : 'No submissions'}
                </span>
                <span className="accent">{fmt(t.paid)} pts awarded</span>
              </div>
              <div className="row wrap">
                <button onClick={() => open(t.id)}>Review · {t.pending}</button>
                <button onClick={() => nav('library', { mission: t.id })}>{t.submissions} recordings</button>
                {canEdit && <button onClick={() => set(t)}>Edit</button>}
              </div>
            </article>
          );
        })}
      </div>
      <p>
        ¹ One entry per person per mission, including TikTok and QR challenges. Published schedules use the festival
        clock.
      </p>
      <div className="row">
        <button onClick={() => nav('analytics')}>Completion analysis</button>
        <button onClick={() => router.navigate('/missions')}>View attendee missions</button>
      </div>
      {editor !== undefined && <TaskEditor task={editor ?? undefined} close={() => set(undefined)} />}
      {current && <Reviews task={current} close={() => open(undefined)} />}
    </div>
  );
}
export function Store() {
  const { data, catalog, edition } = useDesk();
  const [page, go] = useState(0),
    [status, filter] = useState('');
  const history = useList<Page<Receipt>>('receipts', { offset: page * 12, status }, !edition.readOnly);
  if (edition.readOnly) return <Blank>Store data is not available for archived editions.</Blank>;
  const stock = data.inventory;
  return (
    <div className="stack">
      <Numbers
        values={{
          'Total rewards': stock.length,
          'Active offers': stock.filter((s) => s.active).length,
          'Remaining stock': stock.reduce((a, r) => r.remaining + a, 0),
          Redeemed: data.kpis.redeemed.value,
          Used: data.issuedUsed,
          Expired: data.issuedExpired,
          'Points spent': data.spent,
        }}
      />
      <div className="row split">
        <h2>Inventory · most redeemed first</h2>
        {catalog.store === 'attendee' ? (
          <small>Inventory editing and validation require Store permissions.</small>
        ) : (
          <button className="primary" onClick={() => nav('rewards')}>
            {catalog.store === 'organizer' ? 'Manage catalog & validate vouchers' : 'Validate vouchers'}
          </button>
        )}
      </div>
      <div className="box table">
        <table>
          <thead>
            <tr>
              {['Reward', 'Category', 'Location', 'Status', 'Remaining', 'Redeemed'].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stock.map((s) => (
              <tr key={s.id}>
                <td>{s.title}</td>
                <td>{categories[s.category as keyof typeof categories] ?? s.category}</td>
                <td>{s.location}</td>
                <td>{s.active ? 'Active' : 'Inactive'}</td>
                <td>{s.remaining}</td>
                <td>{s.issued}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!stock.length && <Blank>No offers in this catalog.</Blank>}
      </div>
      <div className="row split">
        <h2>Voucher history</h2>
        <select
          aria-label="Voucher status"
          value={status}
          onChange={(e) => {
            filter(e.target.value);
            go(0);
          }}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="used">Used</option>
          <option value="expired">Expired</option>
        </select>
      </div>
      <p>Stock is current. History and points use the issue date. {data.used} vouchers were used during this period.</p>
      {history.error || !history.data ? (
        <Waiting {...history} />
      ) : (
        <>
          {history.data.rows.map((r) => (
            <div className="box row split" key={r.id}>
              <b>
                {r.title} · {r.points} pts
              </b>
              <span>
                {when(r.issued, edition.timezone)} · {r.location}
              </span>
              <span className="tag">
                {r.status} {r.used && when(r.used, edition.timezone)}
              </span>
            </div>
          ))}
          {!history.data.rows.length && <Blank>No matching vouchers.</Blank>}
          <Pages page={page} count={history.data.count} change={go} />
        </>
      )}
    </div>
  );
}
