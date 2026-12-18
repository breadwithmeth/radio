import { useState } from 'react';
import { api, json, type Campaign, type Group, type Location, type Track } from '../api';
import { Icon, IconButton } from '../Icon';
import { DaysPicker, PageHead, TimeInput, daysLabel, fromHHMM, toHHMM, useLoad } from '../util';

type Form = {
  id?: string;
  name: string;
  mode: Campaign['mode'];
  everyN: number;
  atTimes: string;
  maxPerHour: string;
  priority: number;
  daysMask: number;
  startMinute: number;
  endMinute: number;
  startsAt: string;
  endsAt: string;
  trackIds: string[];
  locationIds: string[];
  groupIds: string[];
};

const empty: Form = {
  name: '', mode: 'INTERVAL_TRACKS', everyN: 4, atTimes: '12:00, 18:00', maxPerHour: '', priority: 0, daysMask: 127,
  startMinute: 0, endMinute: 0, startsAt: '', endsAt: '', trackIds: [], locationIds: [], groupIds: [],
};

const modeLabel = (c: Pick<Campaign, 'mode' | 'everyN' | 'atTimes'>) =>
  c.mode === 'INTERVAL_TRACKS' ? `каждые ${c.everyN} трек.` : c.mode === 'INTERVAL_MINUTES' ? `каждые ${c.everyN} мин` : `в ${c.atTimes.map(toHHMM).join(', ')}`;

export function Campaigns() {
  const [campaigns, reload] = useLoad<Campaign[]>('/campaigns', []);
  const [tracks] = useLoad<Track[]>('/tracks', []);
  const [locations] = useLoad<Location[]>('/locations', []);
  const [groups] = useLoad<Group[]>('/groups', []);
  const [f, setF] = useState<Form>(empty);
  const ads = tracks.filter((t) => t.kind !== 'MUSIC' && !t.fileMissing);
  const title = (id: string) => tracks.find((t) => t.id === id)?.title ?? '?';

  const toggle = (key: 'trackIds' | 'locationIds' | 'groupIds', id: string) =>
    setF({ ...f, [key]: f[key].includes(id) ? f[key].filter((x) => x !== id) : [...f[key], id] });

  function edit(c: Campaign) {
    setF({
      id: c.id, name: c.name, mode: c.mode, everyN: c.everyN ?? 4, atTimes: c.atTimes.map(toHHMM).join(', '),
      maxPerHour: c.maxPerHour?.toString() ?? '', priority: c.priority, daysMask: c.daysMask, startMinute: c.startMinute, endMinute: c.endMinute,
      startsAt: c.startsAt?.slice(0, 10) ?? '', endsAt: c.endsAt?.slice(0, 10) ?? '', trackIds: c.tracks.map((t) => t.trackId),
      locationIds: c.targets.flatMap((t) => (t.locationId ? [t.locationId] : [])), groupIds: c.targets.flatMap((t) => (t.groupId ? [t.groupId] : [])),
    });
    scrollTo({ top: 0, behavior: 'smooth' });
  }

  function save() {
    const body = {
      name: f.name, mode: f.mode, priority: f.priority, daysMask: f.daysMask, startMinute: f.startMinute, endMinute: f.endMinute,
      everyN: f.mode === 'FIXED_TIMES' ? null : f.everyN,
      atTimes: f.mode === 'FIXED_TIMES' ? f.atTimes.split(/[,\s]+/).filter(Boolean).map(fromHHMM) : [],
      maxPerHour: f.maxPerHour ? Number(f.maxPerHour) : null,
      startsAt: f.startsAt ? new Date(`${f.startsAt}T00:00:00`).toISOString() : null,
      endsAt: f.endsAt ? new Date(`${f.endsAt}T23:59:59`).toISOString() : null,
      trackIds: f.trackIds, locationIds: f.locationIds, groupIds: f.groupIds,
    };
    api(f.id ? `/campaigns/${f.id}` : '/campaigns', json(f.id ? 'PUT' : 'POST', body)).then(() => {
      setF(empty);
      reload();
    });
  }

  return (
    <>
      <PageHead title="Реклама" note="Ролики встают между треками. Внутри кампании ролики идут по очереди, подряд — не больше трёх роликов." />
      <div className="card">
        <h3>{f.id ? `Редактирование: ${f.name}` : 'Новая кампания'}</h3>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field grow">
            <span className="label">Название</span>
            <input placeholder="Например, «Новогодняя акция»" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Как часто</span>
            <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as Campaign['mode'] })}>
              <option value="INTERVAL_TRACKS">Каждые N треков</option>
              <option value="INTERVAL_MINUTES">Каждые N минут</option>
              <option value="FIXED_TIMES">В заданное время</option>
            </select>
          </label>
          {f.mode === 'FIXED_TIMES' ? (
            <label className="field">
              <span className="label">Время выходов</span>
              <input placeholder="12:00, 18:00" value={f.atTimes} onChange={(e) => setF({ ...f, atTimes: e.target.value })} />
            </label>
          ) : (
            <label className="field">
              <span className="label">{f.mode === 'INTERVAL_TRACKS' ? 'N треков' : 'N минут'}</span>
              <input type="number" min={1} value={f.everyN} onChange={(e) => setF({ ...f, everyN: Number(e.target.value) })} />
            </label>
          )}
          <label className="field">
            <span className="label">Не чаще, раз/час</span>
            <input type="number" min={1} placeholder="без лимита" style={{ width: 120 }} value={f.maxPerHour} onChange={(e) => setF({ ...f, maxPerHour: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Приоритет</span>
            <input type="number" value={f.priority} onChange={(e) => setF({ ...f, priority: Number(e.target.value) })} />
          </label>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            <span className="label">Начало кампании</span>
            <input type="date" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Конец кампании</span>
            <input type="date" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Часы с</span>
            <TimeInput value={f.startMinute} onChange={(startMinute) => setF({ ...f, startMinute })} />
          </label>
          <label className="field">
            <span className="label">до</span>
            <TimeInput value={f.endMinute} onChange={(endMinute) => setF({ ...f, endMinute })} />
          </label>
          <span className="field">
            <span className="label">Дни</span>
            <DaysPicker value={f.daysMask} onChange={(daysMask) => setF({ ...f, daysMask })} />
          </span>
        </div>
        <div className="cols" style={{ marginTop: 20 }}>
          <div>
            <span className="label">Ролики — идут по очереди</span>
            <div className="list" style={{ maxHeight: 220 }}>
              {ads.map((t) => (
                <div key={t.id}>
                  <label className="check">
                    <input type="checkbox" checked={f.trackIds.includes(t.id)} onChange={() => toggle('trackIds', t.id)} /> {t.title}
                  </label>
                </div>
              ))}
              {!ads.length && <div className="muted">Загрузите ролики на вкладке «Треки» с типом «Реклама».</div>}
            </div>
          </div>
          <div>
            <span className="label">Где крутить — ничего не выбрано значит везде</span>
            <div className="list" style={{ maxHeight: 220 }}>
              {groups.map((g) => (
                <div key={g.id}>
                  <label className="check">
                    <input type="checkbox" checked={f.groupIds.includes(g.id)} onChange={() => toggle('groupIds', g.id)} /> <Icon name="group" /> {g.name}
                  </label>
                </div>
              ))}
              {locations.map((l) => (
                <div key={l.id}>
                  <label className="check">
                    <input type="checkbox" checked={f.locationIds.includes(l.id)} onChange={() => toggle('locationIds', l.id)} /> <Icon name="pin" /> {l.name}
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="row" style={{ marginTop: 20 }}>
          <button className="primary" disabled={!f.name || !f.trackIds.length} onClick={save}>
            {f.id ? 'Сохранить изменения' : 'Создать кампанию'}
          </button>
          {f.id && <button onClick={() => setF(empty)}>Отмена</button>}
        </div>
      </div>

      <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Вкл</th>
            <th>Кампания</th>
            <th>Частота</th>
            <th>Период</th>
            <th>Когда</th>
            <th>Ролики</th>
            <th>Где</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => {
            const expired = c.endsAt && new Date(c.endsAt) < new Date();
            return (
              <tr key={c.id}>
                <td>
                  <input type="checkbox" aria-label={`Кампания «${c.name}» включена`} checked={c.enabled} onChange={(e) => api(`/campaigns/${c.id}`, json('PATCH', { enabled: e.target.checked })).then(reload)} />
                </td>
                <td>
                  <span className="title-cell">{c.name}</span>{' '}
                  {expired ? <span className="badge">завершена</span> : c.enabled ? <span className="badge ok"><span className="dot" />идёт</span> : <span className="badge">выключена</span>}
                </td>
                <td>
                  {modeLabel(c)}
                  {c.maxPerHour ? <div className="muted">≤ {c.maxPerHour}/час</div> : null}
                </td>
                <td>
                  {c.startsAt ? new Date(c.startsAt).toLocaleDateString() : '…'} — {c.endsAt ? new Date(c.endsAt).toLocaleDateString() : '…'}
                </td>
                <td>
                  {daysLabel(c.daysMask)}
                  <div className="muted">{c.startMinute === c.endMinute ? 'весь день' : `${toHHMM(c.startMinute)}–${toHHMM(c.endMinute)}`}</div>
                </td>
                <td>{c.tracks.map((t) => title(t.trackId)).join(', ')}</td>
                <td>{c.targets.length ? `${c.targets.length} цел.` : 'все точки'}</td>
                <td className="actions">
                  <IconButton icon="edit" label={`Изменить «${c.name}»`} onClick={() => edit(c)} />
                  <IconButton icon="close" label={`Удалить «${c.name}»`} onClick={() => confirm(`Удалить кампанию «${c.name}»?`) && api(`/campaigns/${c.id}`, { method: 'DELETE' }).then(reload)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!campaigns.length && <div className="empty">Кампаний пока нет.</div>}
      </div>
    </>
  );
}
