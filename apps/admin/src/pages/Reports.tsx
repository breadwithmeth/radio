import { useState } from 'react';
import { api, API_URL, getToken, type Campaign, type Location, type Track } from '../api';
import { Icon } from '../Icon';
import { PageHead, dur, useLoad } from '../util';

interface Row { locationId: string; trackId: string; campaignId: string | null; source: string; plays: number; playedMs: number }

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function Reports() {
  const [locations] = useLoad<Location[]>('/locations', []);
  const [campaigns] = useLoad<Campaign[]>('/campaigns', []);
  const [tracks] = useLoad<Track[]>('/tracks', []);
  const [from, setFrom] = useState(iso(new Date(Date.now() - 7 * 864e5)));
  const [to, setTo] = useState(iso(new Date()));
  const [locationId, setLocationId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [source, setSource] = useState('AD');
  const [rows, setRows] = useState<Row[] | null>(null);

  const query = () => {
    const p = new URLSearchParams({ from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(`${to}T23:59:59.999`).toISOString() });
    if (locationId) p.set('locationId', locationId);
    if (campaignId) p.set('campaignId', campaignId);
    if (source) p.set('source', source);
    return p;
  };

  async function downloadCsv() {
    const res = await fetch(`${API_URL}/api/reports/plays.csv?${query()}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = `plays_${from}_${to}.csv`;
    a.click();
  }

  const name = <T extends { id: string }>(list: T[], id: string | null, f: (x: T) => string) => {
    const x = id ? list.find((i) => i.id === id) : undefined;
    return x ? f(x) : '—';
  };
  const total = rows?.reduce((s, r) => s + r.plays, 0) ?? 0;

  return (
    <>
      <PageHead title="Отчёты" note="Каждый выход ролика записывается плеером — даже без интернета, данные дойдут при подключении. CSV можно отправить рекламодателю." />
      <div className="card row" style={{ alignItems: 'flex-end' }}>
        <label className="field">
          <span className="label">С</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span className="label">По</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="field">
          <span className="label">Что</span>
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="AD">Реклама</option>
          <option value="ANNOUNCE">Объявления</option>
          <option value="MUSIC">Музыка</option>
          <option value="">Всё</option>
        </select>
        </label>
        <label className="field">
          <span className="label">Кампания</span>
        <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
          <option value="">Все кампании</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        </label>
        <label className="field">
          <span className="label">Точка</span>
        <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">Все точки</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        </label>
        <span className="spacer" />
        <button className="primary" onClick={() => api<Row[]>(`/reports/summary?${query()}`).then(setRows)}>
          Показать
        </button>
        <button onClick={downloadCsv}>
          <Icon name="download" /> CSV, каждый выход
        </button>
      </div>
      {rows && (
        <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Точка</th>
              <th>Кампания</th>
              <th>Трек</th>
              <th>Тип</th>
              <th className="num">Выходов</th>
              <th className="num">Звучало</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .sort((a, b) => b.plays - a.plays)
              .map((r, i) => (
                <tr key={i}>
                  <td>{name(locations, r.locationId, (l) => l.name)}</td>
                  <td>{name(campaigns, r.campaignId, (c) => c.name)}</td>
                  <td>{name(tracks, r.trackId, (t) => t.title)}</td>
                  <td>{{ AD: 'Реклама', ANNOUNCE: 'Объявление', MUSIC: 'Музыка' }[r.source] ?? r.source}</td>
                  <td className="num">{r.plays}</td>
                  <td className="num">{dur(r.playedMs)}</td>
                </tr>
              ))}
            <tr>
              <td colSpan={4}>
                <b>Итого</b>
              </td>
              <td className="num">
                <b>{total}</b>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
        {!rows.length && <div className="empty">За этот период выходов нет.</div>}
        </div>
      )}
    </>
  );
}
