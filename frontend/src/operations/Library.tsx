import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Grid2X2, List, Play } from 'lucide-react-native';
import type { Footage, Highlight, Page, Selection } from '../../../contract/operations';
import { videoCategories, type LibraryClip } from '../../../contract/types';
import { getUserClips, operations } from '../api';
import { Blank, Dialog, Pages, Waiting, elapsed, useDesk, useList, useWrite, when } from './desk';

const label = (v: Footage) => v.artist || v.zone || '@' + v.author;
function CategoryBadge({ v }: { v: Footage }) {
  return v.category ? <div><span className="tag">{videoCategories[v.category]}</span></div> : null;
}

function State({ v }: { v: Footage }) {
  return (
    <span className={'tag ' + (v.downloadable ? 'success' : '')}>
      {v.downloadable ? 'Approved' : v.status === 'accepted' ? 'Restricted' : v.status}
    </span>
  );
}
function Viewer({ v, pick }: { v: Footage; pick?: Highlight }) {
  const [source, renew] = useState(v.preview);
  const [dimensions, measure] = useState('');
  return v.preview ? (
    <>
      <video
        controls
        playsInline
        poster={v.thumb ?? undefined}
        src={source ?? v.preview}
        onError={() => {
          if (source !== v.preview) renew(v.preview);
        }}
        onLoadedMetadata={({ currentTarget: el }) => {
          measure(el.videoWidth + ' × ' + el.videoHeight);
          if (pick) el.currentTime = pick.start;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (pick && el.currentTime >= pick.end) {
            el.pause();
            el.currentTime = pick.start;
          }
        }}
      />
      {dimensions && <small>Preview · {dimensions}</small>}
    </>
  ) : (
    <Blank>No licensed preview. {v.reason?.replaceAll('_', ' ')}</Blank>
  );
}
function ReelPlayer({ reel, close }: { reel: Selection; close: () => void }) {
  const [index, show] = useState(0);
  const pick = reel.picks[index];
  const query = useList<Page<Footage>>('library', { video: pick.video, status: 'approved' });
  const item = query.data?.rows[0];
  return (
    <Dialog title={reel.title} close={close}>
      {!query.data ? (
        <Waiting {...query} />
      ) : item ? (
        <Viewer key={index} v={item} pick={pick} />
      ) : (
        <Blank>Recording no longer available.</Blank>
      )}
      <div className="row wrap">
        {reel.picks.map((p, i) => (
          <button key={i} className={index === i ? 'primary' : ''} onClick={() => show(i)}>
            {i + 1} · {elapsed(p.start)} – {elapsed(p.end)}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
function Collections({ picks, update }: { picks: Highlight[]; update: (p: Highlight[]) => void }) {
  const { user, edition, canEdit, data } = useDesk();
  const reels = useList<{ items: Selection[] }>('reels');
  const [clips, set] = useState<LibraryClip[]>(),
    [failed, error] = useState(''),
    [run, again] = useState(0);
  const [current, watch] = useState<Selection>(),
    [clip, view] = useState<LibraryClip>();
  const write = useWrite();
  useEffect(() => {
    let active = true;
    if (!user.id) {  // guest view of the open dashboard: no own edits
      set([]);
      return;
    }
    getUserClips(user.id)
      .then((result) => {
        if (active) set(result.items);
      })
      .catch((e) => {
        if (active) error(e.message);
      });
    return () => {
      active = false;
    };
  }, [user.id, run]);
  const edits = clips?.filter(
    (c) =>
      c.festival?.name === edition.name &&
      c.festival.startsAt.slice(0, 10) === edition.startsAt.slice(0, 10) &&
      c.createdAt &&
      Date.parse(c.createdAt) >= Date.parse(data.start) &&
      Date.parse(c.createdAt) < Date.parse(data.end)
  );
  return (
    <div className="stack">
      <article className="box stack">
        <h2>Manual collections</h2>
        <p>
          Choose an approved video and mark a highlight. Export is limited to authorized Crowdly use. Advertising
          requires separate rights.
        </p>
        {!!picks.length && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = new FormData(e.currentTarget).get('title');
              void write.save('reels', { title, picks }, 'Collection saved', () => update([]));
            }}
          >
            {picks.map((p, i) => (
              <div className="row" key={i}>
                {p.video} · {elapsed(p.start)} – {elapsed(p.end)}
                <button type="button" onClick={() => update(picks.filter((_, k) => k !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <div className="row">
              <input aria-label="Collection name" placeholder="Collection name" name="title" required minLength={2} />
              <button disabled={write.busy || !canEdit} className="primary">
                Save collection
              </button>
            </div>
          </form>
        )}
        {write.feedback}
        {!reels.data ? (
          <Waiting {...reels} />
        ) : (
          <div className="row wrap">
            {reels.data.items.map((r) => (
              <button key={r.id} onClick={() => watch(r)}>
                <Play size={14} />
                {r.title} · {r.picks.length}
              </button>
            ))}
          </div>
        )}
        {current && <ReelPlayer reel={current} close={() => watch(undefined)} />}
      </article>
      <div className="box stack">
        <h2>My generated edits</h2>
        {failed ? (
          <Waiting
            error={failed}
            retry={() => {
              error('');
              again((n) => n + 1);
            }}
          />
        ) : !edits?.length ? (
          <p>No generated edits in this period.</p>
        ) : (
          edits.map((c) => (
            <button key={c.id} disabled={!c.url} onClick={() => view(c)}>
              {c.songPlayId} · {c.status} · {elapsed(c.durationS)}
            </button>
          ))
        )}
        {clip?.url && (
          <Dialog title="Edit preview" close={() => view(undefined)}>
            <video controls src={clip.url} />
          </Dialog>
        )}
        <div className="row wrap">
          {data.shows.flatMap((s) =>
            s.setlist
              .filter((t) => data.performances.some((p) => p.name === s.id))
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => router.navigate({ pathname: '/replay', params: { songPlayId: t.id } })}
                >
                  {s.artist} · {t.title} · Check Replay
                </button>
              ))
          )}
        </div>
      </div>
    </div>
  );
}
export function Library({ studio = false }: { studio?: boolean }) {
  const query = useLocalSearchParams<Record<string, string>>();
  const { data, edition, filters, canEdit, user } = useDesk();
  const [filter, apply] = useState<Record<string, string>>({}),
    [grid, tiles] = useState(true),
    [page, go] = useState(0);
  const [checked, mark] = useState<string[]>([]),
    [selected, select] = useState(''),
    [review, decide] = useState<string[]>([]);
  const [picks, update] = useState<Highlight[]>([]);
  const [search, type] = useState('');
  const key = JSON.stringify(query);
  function reset(next: Record<string, string>) {
    apply(next);
    mark([]);
    select('');
    decide([]);
    go(0);
  }
  useEffect(() => {
    const { stage, zone, status, video, contributor, mission, performance } = query;
    reset({ stage, zone, status, video, contributor, mission, performance });
    select(video || '');
    type('');
    update([]);
  }, [key, filters]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (search !== (filter.search ?? '')) reset({ ...filter, search });
    }, 300);
    return () => clearTimeout(id);
  }, [search]);
  const result = useList<Page<Footage>>('library', {
    ...filter,
    category: filter.category || undefined,
    offset: page * 12,
    ...(studio ? { status: 'approved' } : {}),
  });
  const rows = result.data?.rows ?? [],
    item = rows.find((v) => v.id === selected);
  const write = useWrite();
  const canModerate = user.role !== 'user' && !studio && !edition.readOnly;
  function choices(name: string, title: string, values: string[][]) {
    return (
      <select
        aria-label={title}
        value={filter[name] || ''}
        onChange={(e) => reset({ ...filter, [name]: e.target.value })}
      >
        <option value="">{title}</option>
        {values.map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
    );
  }
  const check = (v: Footage) =>
    canModerate && (
      <input
        type="checkbox"
        aria-label={'Select ' + v.id}
        disabled={!v.preview}
        checked={checked.includes(v.id)}
        onChange={() => mark(checked.includes(v.id) ? checked.filter((k) => k !== v.id) : [...checked, v.id])}
      />
    );
  async function download(v: Footage) {
    try {
      const res = await operations<{ url: string }>('download/' + encodeURIComponent(v.id), { ...filters });
      const a = document.createElement('a');
      a.href = res.url;
      a.download = 'preview.mp4';
      a.rel = 'noreferrer';
      a.click();
    } catch (e) {
      write.show(String(e));
    }
  }
  return (
    <div className="stack">
      {studio && <Collections picks={picks} update={update} />}
      <div className="row wrap">
        <input
          type="search"
          aria-label="Search recordings"
          value={search}
          placeholder="Search artist, track, contributor…"
          style={{ flex: 1, minWidth: 190 }}
          onChange={(e) => type(e.target.value)}
        />
        {choices(
          'stage',
          'All stages',
          data.sites.filter((s) => s.kind === 'stage').map((s) => [s.id, s.name])
        )}
        {choices(
          'zone',
          'All zones',
          data.sites.map((s) => [s.id, s.name])
        )}
        {choices(
          'artist',
          'All artists',
          [...new Set(data.shows.map((s) => s.artist))].map((s) => [s, s])
        )}
        {choices(
          'performance',
          'Performances',
          data.shows.map((s) => [s.id, s.artist + ' · ' + when(s.startsAt, edition.timezone, true)])
        )}
        {!studio && choices('category', 'All categories', Object.entries(videoCategories))}
        {!studio &&
          choices('status', 'All statuses', [
            ['approved', 'Approved'],
            ['processing', 'Processing'],
            ['rejected', 'Rejected'],
            ['moderated', 'Removed'],
          ])}
        {choices('sort', 'Newest first', [
          ['oldest', 'Oldest first'],
          ['capture', 'Recording time'],
          ['duration', 'Longest first'],
        ])}
        <label className="check">
          <input
            type="checkbox"
            checked={filter.hd === 'true'}
            onChange={(e) => reset({ ...filter, hd: String(e.target.checked) })}
          />
          720p+ sources
        </label>
        <button
          onClick={() => {
            type('');
            reset({});
          }}
        >
          Clear filters
        </button>
        <button title={grid ? 'Table view' : 'Grid view'} onClick={() => tiles(!grid)}>
          {grid ? <List size={17} /> : <Grid2X2 size={17} />}
        </button>
        {!!checked.length && (
          <button
            className="primary"
            onClick={() => {
              write.show('');
              decide(checked);
            }}
          >
            Moderate {checked.length}
          </button>
        )}
      </div>
      {!review.length && !selected && write.feedback}
      {result.error || !result.data ? (
        <Waiting {...result} />
      ) : !rows.length ? (
        <Blank>No recordings match the filters.</Blank>
      ) : grid ? (
        <div className="tiles">
          {rows.map((v) => (
            <div className="box stack" key={v.id}>
              <button
                style={{ padding: 0, overflow: 'hidden', aspectRatio: '16 / 9', position: 'relative' }}
                onClick={() => {
                  select(v.id);
                  write.show('');
                }}
              >
                {v.thumb ? (
                  <img src={v.thumb} alt={label(v)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  'Preview unavailable'
                )}
                {v.preview && (
                  <span style={{ position: 'absolute' }}>
                    <Play color="white" />
                  </span>
                )}
              </button>
              <div className="row split">
                {check(v)}
                <b>
                  {label(v)}
                  {v.song ? ' · ' + v.song : ''}
                </b>
                <State v={v} />
              </div>
              {!studio && <CategoryBadge v={v} />}
              <div className="row split">
                <small>
                  {v.stage ?? 'Unassigned'} · {elapsed(v.duration)} · @{v.author}
                </small>
                <button onClick={() => select(v.id)}>Details</button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="box table">
          <table>
            <thead>
              <tr>
                {['', 'Recording', 'Contributor', 'Stage', 'Uploaded', 'Duration', 'Status', ''].map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td>{check(v)}</td>
                  <td>
                    {label(v)} {v.song}
                    {!studio && <CategoryBadge v={v} />}
                  </td>
                  <td>@{v.author}</td>
                  <td>{v.stage || '—'}</td>
                  <td>{when(v.uploaded, edition.timezone)}</td>
                  <td>{elapsed(v.duration)}</td>
                  <td>
                    <State v={v} />
                  </td>
                  <td>
                    <button onClick={() => select(v.id)}>Details</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!result.data && (
        <Pages
          page={page}
          count={result.data.count}
          change={(p) => {
            go(p);
            mark([]);
          }}
        />
      )}
      {item && !review.length && (
        <Dialog title={label(item) + (item.song ? ' · ' + item.song : '')} close={() => select('')}>
          <Viewer key={item.id} v={item} />
          {!studio && <CategoryBadge v={item} />}
          <div className="row split">
            <b>@{item.author}</b>
            <State v={item} />
          </div>
          <p>
            {item.stage ?? 'Stage unknown'} · {item.zone ?? 'No zone'} · {elapsed(item.duration)} ·{' '}
            {item.width ? item.width + ' × ' + item.height : 'Source resolution unavailable'}
          </p>
          <p>
            Recorded {when(item.recorded, edition.timezone)} · Uploaded {when(item.uploaded, edition.timezone)} ·{' '}
            {edition.timezone}
          </p>
          <p>
            {item.moderated || item.reason || 'No manual decision'} · Quality score unavailable {item.tags.join(' · ')}
          </p>
          <small>
            {item.preview
              ? 'Current content license · Crowdly replay and edits only. Separate rights required for advertising.'
              : 'No preview rights or processing incomplete.'}
          </small>
          {write.feedback}
          <div className="row wrap">
            {canModerate && item.preview && (
              <button
                onClick={() => {
                  write.show('');
                  decide([item.id]);
                }}
              >
                Moderate
              </button>
            )}
            {canEdit && item.downloadable && <button onClick={() => download(item)}>Download preview</button>}
            {item.songId && item.downloadable && !edition.readOnly && (
              <button
                onClick={() =>
                  router.navigate({ pathname: '/replay', params: { songPlayId: item.songId, videoId: item.id } })
                }
              >
                Multicam
              </button>
            )}
          </div>
          {studio && canEdit && !!item.duration && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const start = Number(form.get('start')),
                  end = Number(form.get('end'));
                if (end <= start) return write.show('End must be after start.');
                update([...picks, { video: item.id, start, end }]);
                select('');
                write.show('Highlight added. Save the collection above.');
              }}
            >
              <div className="pair">
                {['start', 'end'].map((k) => (
                  <label key={k}>
                    {k} (seconds)
                    <input
                      type="number"
                      step="any"
                      min={0}
                      required
                      max={item.duration!}
                      name={k}
                      defaultValue={k === 'start' ? 0 : item.duration!}
                    />
                  </label>
                ))}
              </div>
              <button className="primary">Add highlight</button>
            </form>
          )}
        </Dialog>
      )}
      {!!review.length && (
        <Dialog title={'Review ' + review.length + ' recording(s)'} close={() => decide([])}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const field = new FormData(e.currentTarget);
              void write.save(
                'moderation',
                { ids: review, reason: field.get('reason'), approved: field.get('decision') === 'yes' },
                'Decision recorded',
                () => {
                  decide([]);
                  select('');
                  mark([]);
                }
              );
            }}
          >
            <label>
              Decision
              <select name="decision" required defaultValue="">
                <option value="">Choose…</option>
                <option value="yes">Approve</option>
                <option value="no">Reject</option>
              </select>
            </label>
            <label>
              Moderation reason
              <textarea required name="reason" minLength={3} maxLength={400} />
            </label>
            {write.feedback}
            <button className="primary" disabled={write.busy}>
              Confirm moderation
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
