import { useEffect, useState } from 'react';
import { api, json, type Playlist, type Track } from '../api';
import { Icon, IconButton } from '../Icon';
import { PageHead, dur, useLoad } from '../util';

export function Playlists() {
  const [playlists, reload] = useLoad<Playlist[]>('/playlists', []);
  const [tracks] = useLoad<Track[]>('/tracks', []);
  const [selId, setSelId] = useState<string | null>(null);
  const [items, setItems] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');

  const sel = playlists.find((p) => p.id === selId) ?? null;
  useEffect(() => {
    setItems(sel?.items.map((i) => i.trackId) ?? []);
    setDirty(false);
  }, [sel]);

  const byId = new Map(tracks.map((t) => [t.id, t]));
  const music = tracks.filter((t) => t.kind !== 'AD' && !t.fileMissing && !items.includes(t.id) && t.title.toLowerCase().includes(q.toLowerCase()));
  const update = (next: string[]) => (setItems(next), setDirty(true));
  const move = (i: number, d: number) => {
    const n = items.slice();
    [n[i], n[i + d]] = [n[i + d]!, n[i]!];
    update(n);
  };
  const total = items.reduce((s, id) => s + (byId.get(id)?.durationMs ?? 0), 0);

  return (
    <>
      <PageHead title="Плейлисты" note="Какой плейлист где и когда играет, задаётся на вкладке «Расписание» или как плейлист точки по умолчанию.">
        <input placeholder="Название нового плейлиста" aria-label="Название нового плейлиста" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!name} onClick={() => api('/playlists', json('POST', { name })).then((p) => (setName(''), reload(), setSelId(p.id)))}>
          <Icon name="plus" /> Создать
        </button>
      </PageHead>
      <div className="row" style={{ marginBottom: 24 }} role="tablist" aria-label="Плейлисты">
        {playlists.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === selId} className={p.id === selId ? 'selected' : ''} onClick={() => setSelId(p.id)}>
            {p.name} <span style={{ opacity: 0.7 }}>{p.items.length}</span>
          </button>
        ))}
        {!playlists.length && <span className="muted">Плейлистов пока нет.</span>}
      </div>

      {sel && (
        <div className="cols">
          <div className="card">
            <div className="row" style={{ marginBottom: 14 }}>
              <h3>{sel.name}</h3>
              <span className="muted">
                {items.length} треков · {Math.round(total / 60000)} мин
              </span>
            </div>
            <div className="row" style={{ marginBottom: 14 }}>
              <label className="check">
                <input type="checkbox" checked={sel.shuffle} onChange={(e) => api(`/playlists/${sel.id}`, json('PATCH', { shuffle: e.target.checked })).then(reload)} />
                Перемешивать
              </label>
              <span className="spacer" />
              <button onClick={() => confirm(`Удалить плейлист «${sel.name}»?`) && api(`/playlists/${sel.id}`, { method: 'DELETE' }).then(() => (setSelId(null), reload()))}>
                Удалить
              </button>
              <button className="primary" disabled={!dirty} onClick={() => api(`/playlists/${sel.id}/items`, json('PUT', { trackIds: items })).then(reload)}>
                {dirty ? 'Сохранить' : 'Сохранено'}
              </button>
            </div>
            <div className="list">
              {items.map((id, i) => (
                <div key={id}>
                  <span>
                    <span className="n">{i + 1}</span> {byId.get(id)?.title ?? id}
                  </span>
                  <span className="row" style={{ gap: 2, flexWrap: 'nowrap' }}>
                    <span className="muted" style={{ marginRight: 8 }}>{dur(byId.get(id)?.durationMs ?? 0)}</span>
                    <IconButton icon="up" label="Выше" disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton icon="down" label="Ниже" disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                    <IconButton icon="close" label="Убрать из плейлиста" onClick={() => update(items.filter((x) => x !== id))} />
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <div className="row">
              <h3>Библиотека</h3>
              <span className="spacer" />
              <input placeholder="Поиск" aria-label="Поиск в библиотеке" value={q} onChange={(e) => setQ(e.target.value)} />
              <button disabled={!music.length} onClick={() => update([...items, ...music.map((t) => t.id)])}>
                Добавить все {music.length}
              </button>
            </div>
            <div className="list">
              {music.map((t) => (
                <div key={t.id}>
                  <span>{t.title}</span>
                  <IconButton icon="plus" label={`Добавить «${t.title}»`} onClick={() => update([...items, t.id])} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
