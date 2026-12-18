import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { api, API_URL, getToken, json, type Group, type LiveStatus, type Location, type Playlist, type Track } from '../api';
import { Icon, IconButton } from '../Icon';
import { PageHead, Volume, useLoad } from '../util';

function since(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  if (m < 60 * 24) return `${Math.round(m / 60)} ч назад`;
  return new Date(iso).toLocaleDateString();
}

export function Locations() {
  const [locations, reload, setLocations] = useLoad<Location[]>('/locations', []);
  const [groups, reloadGroups] = useLoad<Group[]>('/groups', []);
  const [playlists] = useLoad<Playlist[]>('/playlists', []);
  const [tracks] = useLoad<Track[]>('/tracks', []);
  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [announceId, setAnnounceId] = useState('');

  // живые статусы плееров
  useEffect(() => {
    const s = io(`${API_URL}/admin`, { auth: { token: getToken() } });
    const apply = (id: string, st: LiveStatus) => setLocations((ls) => ls.map((l) => (l.id === id ? { ...l, live: st } : l)));
    s.on('statuses', (all: Record<string, LiveStatus>) => Object.entries(all).forEach(([id, st]) => apply(id, st)));
    s.on('status', ({ locationId, status }: { locationId: string; status: LiveStatus }) => apply(locationId, status));
    return () => {
      s.disconnect();
    };
  }, [setLocations]);

  const cmd = (id: string, body: object) => api(`/locations/${id}/command`, json('POST', body));
  const patch = (id: string, body: object) => api(`/locations/${id}`, json('PATCH', body)).then(reload);
  const announcements = tracks.filter((t) => t.kind !== 'MUSIC' && !t.fileMissing);

  const online = locations.filter((l) => l.live?.online);
  const onAir = online.filter((l) => l.live?.nowPlaying && !l.live.paused);
  const ads = onAir.filter((l) => l.live?.nowPlaying?.kind !== 'MUSIC');

  return (
    <>
      <PageHead title="Точки" note="Что играет на каждой точке прямо сейчас. Статусы обновляются сами." />

      <div className="stats">
        <div className="stat"><b>{online.length}<small> / {locations.length}</small></b><span>точек на связи</span></div>
        <div className="stat"><b>{onAir.length}</b><span>сейчас играют</span></div>
        <div className="stat"><b>{ads.length}</b><span>в рекламной паузе</span></div>
        <div className="stat"><b>{locations.length - online.length}</b><span>без связи — играют из кэша или выключены</span></div>
      </div>

      <div className="card">
        <div className="row">
          <label className="field grow">
            <span className="label">Новая точка</span>
            <span className="row">
              <input className="grow" placeholder="Например, «Абая 150»" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="primary" disabled={!name} onClick={() => api('/locations', json('POST', { name })).then(() => (setName(''), reload()))}>
                <Icon name="plus" /> Добавить
              </button>
            </span>
          </label>
          <label className="field grow">
            <span className="label">Новая группа — город или формат</span>
            <span className="row">
              <input className="grow" placeholder="Например, «Алматы»" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
              <button disabled={!groupName} onClick={() => api('/groups', json('POST', { name: groupName })).then(() => (setGroupName(''), reloadGroups()))}>
                <Icon name="plus" /> Добавить
              </button>
            </span>
          </label>
          <label className="field grow">
            <span className="label">Срочное объявление — музыка приглушается</span>
            <span className="row">
              <select className="grow" style={{ maxWidth: 'none' }} value={announceId} onChange={(e) => setAnnounceId(e.target.value)}>
                <option value="">Выберите ролик</option>
                {announcements.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <button disabled={!announceId} onClick={() => confirm('Запустить объявление на ВСЕХ точках?') && cmd('all', { type: 'announce', trackId: announceId })}>
                <Icon name="announce" /> Везде
              </button>
            </span>
          </label>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Точка</th>
              <th>Связь</th>
              <th>Сейчас играет</th>
              <th>Группа</th>
              <th>Плейлист по умолчанию</th>
              <th>Громкость</th>
              <th className="num">Управление</th>
              <th>Токен плеера</th>
            </tr>
          </thead>
          <tbody>
            {locations.map((l) => {
              const live = l.live?.online ? l.live : null;
              return (
                <tr key={l.id}>
                  <td className="title-cell">{l.name}</td>
                  <td>
                    {live ? (
                      <span className="badge ok"><span className="dot" />на связи</span>
                    ) : (
                      <span className="badge err"><span className="dot" />нет связи</span>
                    )}
                    <div className="muted" style={{ marginTop: 4 }}>
                      {live
                        ? `кэш ${live.cache.ready} из ${live.cache.total}`
                        : l.lastSeenAt
                          ? `был ${since(l.lastSeenAt)}`
                          : 'ещё не подключался'}
                    </div>
                  </td>
                  <td style={{ maxWidth: 240 }}>
                    {live?.nowPlaying ? (
                      <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        {live.paused ? <span className="badge">пауза</span> : live.nowPlaying.kind !== 'MUSIC' && <span className="badge solid">реклама</span>}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{live.nowPlaying.title}</span>
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <select aria-label={`Группа точки ${l.name}`} value={l.groupId ?? ''} onChange={(e) => patch(l.id, { groupId: e.target.value || null })}>
                      <option value="">Без группы</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select aria-label={`Плейлист по умолчанию для ${l.name}`} value={l.defaultPlaylistId ?? ''} onChange={(e) => patch(l.id, { defaultPlaylistId: e.target.value || null })}>
                      <option value="">Не выбран</option>
                      {playlists.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <Volume value={l.volume} onCommit={(volume) => volume !== l.volume && patch(l.id, { volume })} />
                  </td>
                  <td className="actions">
                    <span className="btn-group">
                      <IconButton icon="skip" label="Пропустить трек" disabled={!live} onClick={() => cmd(l.id, { type: 'skip' })} />
                      {live?.paused ? (
                        <IconButton icon="play" label="Продолжить" onClick={() => cmd(l.id, { type: 'resume' })} />
                      ) : (
                        <IconButton icon="pause" label="Пауза" disabled={!live} onClick={() => cmd(l.id, { type: 'pause' })} />
                      )}
                      <IconButton icon="announce" label={announceId ? 'Объявление на этой точке' : 'Сначала выберите ролик объявления выше'} disabled={!announceId || !live} onClick={() => cmd(l.id, { type: 'announce', trackId: announceId })} />
                      <IconButton icon="sync" label="Синхронизировать" disabled={!live} onClick={() => cmd(l.id, { type: 'resync' })} />
                    </span>
                  </td>
                  <td>
                    <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                      <code>{l.token}</code>
                      <IconButton icon="key" label="Перевыпустить токен" onClick={() => confirm('Старый токен перестанет работать. Продолжить?') && api(`/locations/${l.id}/token`, { method: 'POST' }).then(reload)} />
                      <IconButton icon="close" label={`Удалить точку «${l.name}»`} onClick={() => confirm(`Удалить точку «${l.name}»?`) && api(`/locations/${l.id}`, { method: 'DELETE' }).then(reload)} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!locations.length && <div className="empty">Точек пока нет. Добавьте первую — и введите её токен в плеере.</div>}
      </div>
    </>
  );
}
