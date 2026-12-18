import { useState } from 'react';
import { api, json, type Group, type Location, type Playlist, type Schedule } from '../api';
import { Icon, IconButton } from '../Icon';
import { DaysPicker, PageHead, TimeInput, daysLabel, toHHMM, useLoad } from '../util';

const empty = { name: '', playlistId: '', target: '', daysMask: 127, startMinute: 9 * 60, endMinute: 13 * 60, priority: 0 };

export function Schedules() {
  const [schedules, reload] = useLoad<Schedule[]>('/schedules', []);
  const [playlists] = useLoad<Playlist[]>('/playlists', []);
  const [locations] = useLoad<Location[]>('/locations', []);
  const [groups] = useLoad<Group[]>('/groups', []);
  const [f, setF] = useState(empty);

  const pl = (id: string) => playlists.find((p) => p.id === id)?.name ?? '?';
  const targetName = (s: Schedule) =>
    s.locationId ? (
      <span className="row" style={{ gap: 6 }}><Icon name="pin" />{locations.find((l) => l.id === s.locationId)?.name}</span>
    ) : s.groupId ? (
      <span className="row" style={{ gap: 6 }}><Icon name="group" />{groups.find((g) => g.id === s.groupId)?.name}</span>
    ) : (
      <span className="row" style={{ gap: 6 }}><Icon name="globe" />Все точки</span>
    );

  function save() {
    const [type, id] = f.target.split(':');
    const { target, ...rest } = f;
    api('/schedules', json('POST', { ...rest, locationId: type === 'loc' ? id : null, groupId: type === 'grp' ? id : null })).then(() => {
      setF(empty);
      reload();
    });
  }

  return (
    <>
      <PageHead
        title="Расписание"
        note="Играет подходящее правило с наибольшим приоритетом; при равном — правило точки важнее группы, группа важнее общего. Если ничего не подходит — плейлист точки по умолчанию. 22:00–02:00 работает через полночь, одинаковые начало и конец — круглосуточно."
      />
      <div className="card">
        <h3>Новое правило</h3>
        <div className="row">
          <label className="field grow">
            <span className="label">Название</span>
            <input placeholder="Например, «Утро»" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Плейлист</span>
          <select value={f.playlistId} onChange={(e) => setF({ ...f, playlistId: e.target.value })}>
            <option value="">Выберите</option>
            {playlists.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          </label>
          <label className="field">
            <span className="label">Где</span>
            <TargetSelect value={f.target} onChange={(target) => setF({ ...f, target })} locations={locations} groups={groups} />
          </label>
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field">
            <span className="label">С</span>
            <TimeInput value={f.startMinute} onChange={(startMinute) => setF({ ...f, startMinute })} />
          </label>
          <label className="field">
            <span className="label">До</span>
            <TimeInput value={f.endMinute} onChange={(endMinute) => setF({ ...f, endMinute })} />
          </label>
          <span className="field">
            <span className="label">Дни</span>
            <DaysPicker value={f.daysMask} onChange={(daysMask) => setF({ ...f, daysMask })} />
          </span>
          <label className="field">
            <span className="label">Приоритет</span>
            <input type="number" value={f.priority} onChange={(e) => setF({ ...f, priority: Number(e.target.value) })} />
          </label>
          <span className="spacer" />
          <button className="primary" disabled={!f.name || !f.playlistId} onClick={save}>
            <Icon name="plus" /> Добавить правило
          </button>
        </div>
      </div>
      <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Вкл</th>
            <th>Название</th>
            <th>Плейлист</th>
            <th>Где</th>
            <th>Время</th>
            <th>Дни</th>
            <th className="num">Приоритет</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {schedules.map((s) => (
            <tr key={s.id}>
              <td>
                <input type="checkbox" aria-label={`Правило «${s.name}» включено`} checked={s.enabled} onChange={(e) => api(`/schedules/${s.id}`, json('PATCH', { enabled: e.target.checked })).then(reload)} />
              </td>
              <td className="title-cell" style={{ opacity: s.enabled ? 1 : 0.5 }}>{s.name}</td>
              <td>{pl(s.playlistId)}</td>
              <td>{targetName(s)}</td>
              <td>{s.startMinute === s.endMinute ? 'круглосуточно' : `${toHHMM(s.startMinute)}–${toHHMM(s.endMinute)}`}</td>
              <td>{daysLabel(s.daysMask)}</td>
              <td className="num">{s.priority}</td>
              <td className="actions">
                <IconButton icon="close" label={`Удалить правило «${s.name}»`} onClick={() => confirm(`Удалить правило «${s.name}»?`) && api(`/schedules/${s.id}`, { method: 'DELETE' }).then(reload)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!schedules.length && <div className="empty">Правил пока нет — все точки играют свой плейлист по умолчанию.</div>}
      </div>
    </>
  );
}

export function TargetSelect(p: { value: string; onChange: (v: string) => void; locations: Location[]; groups: Group[] }) {
  return (
    <select value={p.value} onChange={(e) => p.onChange(e.target.value)}>
      <option value="">Все точки</option>
      <optgroup label="Группы">
        {p.groups.map((g) => (
          <option key={g.id} value={`grp:${g.id}`}>
            {g.name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Точки">
        {p.locations.map((l) => (
          <option key={l.id} value={`loc:${l.id}`}>
            {l.name}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
