import { useEffect, useState } from 'react';
import { getToken, setToken } from './api';
import { Icon } from './Icon';
import { Locations } from './pages/Locations';
import { Tracks } from './pages/Tracks';
import { Playlists } from './pages/Playlists';
import { Schedules } from './pages/Schedules';
import { Campaigns } from './pages/Campaigns';
import { Reports } from './pages/Reports';

const TABS = {
  locations: ['Точки', Locations],
  tracks: ['Треки', Tracks],
  playlists: ['Плейлисты', Playlists],
  schedules: ['Расписание', Schedules],
  campaigns: ['Реклама', Campaigns],
  reports: ['Отчёты', Reports],
} as const;
type Tab = keyof typeof TABS;

const fromHash = (): Tab => {
  const h = location.hash.slice(1);
  return h in TABS ? (h as Tab) : 'locations';
};

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.55} height={size * 0.55} viewBox="0 0 14 14">
        <rect x="1" y="6" width="2" height="7" rx="1" fill="#fcfcfd" />
        <rect x="6" y="2" width="2" height="11" rx="1" fill="#fcfcfd" />
        <rect x="11" y="4" width="2" height="9" rx="1" fill="#fcfcfd" />
      </svg>
    </span>
  );
}

export function App() {
  const [token] = useState(getToken());
  const [tab, setTab] = useState<Tab>(fromHash());

  useEffect(() => {
    const on = () => setTab(fromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    document.title = `${TABS[tab][0]} — Радио точек`;
  }, [tab]);

  if (!token) {
    return (
      <div className="login">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setToken(new FormData(e.currentTarget).get('token') as string);
            location.reload();
          }}
        >
          <BrandMark size={40} />
          <h1>Радио точек</h1>
          <p>Музыка и реклама для всех точек сети — из одной панели.</p>
          <label className="field">
            <span className="label">Токен администратора</span>
            <input name="token" type="password" autoFocus required autoComplete="current-password" />
          </label>
          <button className="primary">Войти</button>
        </form>
      </div>
    );
  }

  const Page = TABS[tab][1];
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#locations" style={{ textDecoration: 'none' }}>
            <BrandMark />
            <span className="brand-name">Радио точек</span>
          </a>
          <nav className="tabs" aria-label="Разделы">
            {(Object.keys(TABS) as Tab[]).map((k) => (
              <a key={k} href={`#${k}`} className={k === tab ? 'active' : ''} aria-current={k === tab ? 'page' : undefined}>
                {TABS[k][0]}
              </a>
            ))}
          </nav>
          <button
            className="link logout"
            onClick={() => {
              localStorage.removeItem('adminToken');
              location.reload();
            }}
          >
            <Icon name="logout" /> Выйти
          </button>
        </div>
      </header>
      <main>
        <Page />
      </main>
    </>
  );
}
