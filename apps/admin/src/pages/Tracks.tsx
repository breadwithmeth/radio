import { useEffect, useRef, useState } from 'react';
import { api, fileUrl, type Track } from '../api';
import { Icon, IconButton } from '../Icon';
import { PageHead, dur, kindLabel, useLoad } from '../util';

/** Один общий плеер на страницу: запуск трека останавливает предыдущий */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = (t: Track) => {
    audio.current ??= new Audio();
    const a = audio.current;
    if (playing === t.id) {
      a.pause();
      setPlaying(null);
      return;
    }
    a.src = fileUrl(t.hash);
    a.onended = () => setPlaying(null);
    void a.play();
    setPlaying(t.id);
  };
  return { playing, toggle };
}

export function Tracks() {
  const [tracks, reload] = useLoad<Track[]>('/tracks', []);
  const [kind, setKind] = useState<Track['kind']>('MUSIC');
  const [busy, setBusy] = useState('');
  const [filter, setFilter] = useState<'' | Track['kind']>('');
  const [q, setQ] = useState('');
  const preview = usePreview();

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    // по 5 файлов за запрос — сервер нормализует каждый через ffmpeg
    const list = Array.from(files);
    for (let i = 0; i < list.length; i += 5) {
      setBusy(`Загружаю и выравниваю громкость: ${Math.min(i + 5, list.length)} из ${list.length}`);
      const fd = new FormData();
      fd.append('kind', kind);
      list.slice(i, i + 5).forEach((f) => fd.append('file', f));
      try {
        await api('/tracks', { method: 'POST', body: fd });
      } catch {
        break;
      }
    }
    setBusy('');
    reload();
  }

  const shown = tracks.filter((t) => (!filter || t.kind === filter) && t.title.toLowerCase().includes(q.toLowerCase()));
  const total = shown.reduce((s, t) => s + t.durationMs, 0);

  return (
    <>
      <PageHead title="Треки" note="Громкость каждого файла выравнивается при загрузке, повторно загруженные файлы не дублируются." />

      <div className="card">
        <div className="row">
          <label className="field">
            <span className="label">Тип</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as Track['kind'])}>
              <option value="MUSIC">Музыка</option>
              <option value="AD">Реклама или объявление</option>
              <option value="JINGLE">Джингл</option>
            </select>
          </label>
          <label className="field">
            <span className="label">Файлы</span>
            <span className="file-pick">
              <button className="primary" disabled={!!busy} tabIndex={-1}>
                <Icon name="upload" /> {busy ? 'Загрузка…' : 'Выбрать и загрузить'}
              </button>
              <input type="file" multiple accept="audio/*" disabled={!!busy} aria-label="Выбрать аудиофайлы" onChange={(e) => upload(e.target.files).then(() => (e.target.value = ''))} />
            </span>
          </label>
          <span className="muted" style={{ alignSelf: 'flex-end', paddingBottom: 10 }} role="status">
            {busy || 'mp3, wav, flac, ogg, m4a — можно выбрать сразу много'}
          </span>
        </div>
        <p className="muted" style={{ margin: '14px 0 0' }}>
          Большие пакеты сгенерированной музыки удобнее импортировать на сервере из папки — команда есть в README.
        </p>
      </div>

      <div className="row" style={{ marginBottom: 16 }}>
        <input placeholder="Поиск по названию" aria-label="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 260 }} />
        <select aria-label="Тип трека" value={filter} onChange={(e) => setFilter(e.target.value as '' | Track['kind'])}>
          <option value="">Все типы</option>
          <option value="MUSIC">Музыка</option>
          <option value="AD">Реклама</option>
          <option value="JINGLE">Джинглы</option>
        </select>
        <span className="spacer" />
        <span className="muted">
          {shown.length} шт. · {Math.round(total / 60000)} мин
        </span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 44 }}><span className="sr-only">Прослушать</span></th>
              <th>Название</th>
              <th>Тип</th>
              <th className="num">Длительность</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.id}>
                <td>
                  <button
                    className="play-btn"
                    aria-pressed={preview.playing === t.id}
                    aria-label={preview.playing === t.id ? `Остановить «${t.title}»` : `Прослушать «${t.title}»`}
                    title={t.fileMissing ? 'Файла нет на сервере' : 'Прослушать'}
                    disabled={t.fileMissing}
                    onClick={() => preview.toggle(t)}
                  >
                    <Icon name={preview.playing === t.id ? 'pause' : 'play'} size={14} />
                  </button>
                </td>
                <td>
                  <input
                    className="inline-input"
                    aria-label="Название трека"
                    defaultValue={t.title}
                    onBlur={(e) => e.target.value !== t.title && api(`/tracks/${t.id}`, { method: 'PATCH', body: JSON.stringify({ title: e.target.value }) })}
                  />
                </td>
                <td>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`badge ${t.kind === 'MUSIC' ? '' : 'solid'}`}>{kindLabel[t.kind]}</span>
                    {t.fileMissing && (
                      <span className="badge err" title="Файл удалён из хранилища — трек не попадёт на точки. Загрузите его заново.">
                        нет файла
                      </span>
                    )}
                  </span>
                </td>
                <td className="num">{dur(t.durationMs)}</td>
                <td className="actions">
                  <IconButton icon="close" label={`Удалить «${t.title}»`} onClick={() => confirm(`Удалить «${t.title}»?`) && api(`/tracks/${t.id}`, { method: 'DELETE' }).then(reload)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <div className="empty">{tracks.length ? 'Ничего не найдено.' : 'Треков пока нет — загрузите первые файлы выше.'}</div>}
      </div>
    </>
  );
}
