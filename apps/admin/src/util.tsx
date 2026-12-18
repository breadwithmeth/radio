import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export function useLoad<T>(path: string, initial: T) {
  const [data, setData] = useState<T>(initial);
  const reload = useCallback(() => api<T>(path).then(setData), [path]);
  useEffect(() => {
    reload();
  }, [reload]);
  return [data, reload, setData] as const;
}

export const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const fromHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const dur = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`;

const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const daysLabel = (mask: number) => (mask === 127 ? 'ежедневно' : DAYS.filter((_, i) => mask & (1 << i)).join(', '));

export function DaysPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <span className="days" role="group" aria-label="Дни недели">
      {DAYS.map((d, i) => (
        <label key={d}>
          <input type="checkbox" checked={!!(value & (1 << i))} onChange={(e) => onChange(e.target.checked ? value | (1 << i) : value & ~(1 << i))} />
          <span>{d}</span>
        </label>
      ))}
    </span>
  );
}

export function TimeInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return <input type="time" value={toHHMM(value)} onChange={(e) => onChange(fromHHMM(e.target.value))} />;
}

export const kindLabel = { MUSIC: 'Музыка', AD: 'Реклама', JINGLE: 'Джингл' } as const;

export function PageHead({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h2>{title}</h2>
        {note && <p className="page-note">{note}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Volume({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <span className="volume">
      <input
        type="range" min={0} max={100} value={v} aria-label="Громкость"
        style={{ ['--fill' as string]: `${v}%` }}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => onCommit(v)}
        onKeyUp={() => onCommit(v)}
      />
      <output>{v}</output>
    </span>
  );
}
