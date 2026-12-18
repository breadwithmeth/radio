import type { RadioApi } from './preload';

declare global {
  interface Window {
    radio: RadioApi;
  }
}

const radio = window.radio;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const music = new Audio();
const announce = new Audio();
let masterVolume = 0.7;
let duck = 1; // 1 = без приглушения, во время объявления меньше
let skipping = false;
let playId = ''; // id текущего трека от main — по нему main отбрасывает устаревшие события

const applyVolume = () => {
  music.volume = Math.max(0, Math.min(1, masterVolume * duck));
  announce.volume = masterVolume;
};

function fade(to: number, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const from = duck;
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      duck = from + (to - from) * k;
      applyVolume();
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    };
    step();
  });
}

const playedMs = () => (music.currentTime || 0) * 1000;

// ---------- Музыка и реклама ----------

radio.on('player:play', async ({ id, url, title }: { id: string; url: string; title: string }) => {
  if (id === playId && music.src === url && !music.paused) return; // уже играет (повтор после перезагрузки окна)
  skipping = false;
  playId = id;
  music.src = url;
  setTitle(title);
  try {
    await music.play();
  } catch (e) {
    // AbortError — play() прервал следующий трек, это не ошибка
    if ((e as Error).name === 'AbortError' || id !== playId) return;
    console.error(e);
    radio.ended(id, 0, false, true);
  }
});

music.addEventListener('ended', () => radio.ended(playId, playedMs(), true));
music.addEventListener('error', () => {
  // битый или пропавший файл — main перекачает его и сделает паузу при повторных ошибках
  if (music.getAttribute('src')) radio.ended(playId, playedMs(), false, true);
});

radio.on('player:skip', async () => {
  if (skipping || !music.src) return;
  skipping = true;
  const saved = duck;
  await fade(0, 600);
  const ms = playedMs();
  music.pause();
  duck = saved;
  applyVolume();
  radio.ended(playId, ms, false);
});

radio.on('player:stop', () => {
  music.pause();
  music.removeAttribute('src');
  setTitle(null);
  setProgress();
});
radio.on('player:pause', () => music.pause());
radio.on('player:resume', () => void music.play());
radio.on('player:volume', (v: number) => {
  masterVolume = v / 100;
  applyVolume();
  $('volume').textContent = String(v);
});

// ---------- Срочные объявления поверх музыки ----------

radio.on('player:announce', async ({ url, trackId }: { url: string; trackId: string }) => {
  const startedAt = new Date().toISOString();
  await fade(0.15, 800);
  announce.src = url;
  announcing = true;
  renderState();
  const done = async (completed: boolean) => {
    announce.onended = announce.onerror = null;
    announcing = false;
    renderState();
    radio.announceEnded({ trackId, startedAt, playedMs: announce.currentTime * 1000, completed });
    await fade(1, 1200);
  };
  announce.onended = () => void done(true);
  announce.onerror = () => void done(false);
  try {
    await announce.play();
  } catch {
    void done(false);
  }
});

// ---------- Статус и настройки ----------

const CONN = {
  online: 'на связи',
  offline: 'нет связи — играем из кэша',
  unauthorized: 'неверный токен точки',
} as const;

let announcing = false;
let last: { paused: boolean; kind: string | null } = { paused: false, kind: null };

const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function setTitle(title: string | null) {
  const el = $('title');
  el.textContent = title ?? 'Тишина — для точки нет плейлиста на это время';
  el.classList.toggle('idle', !title);
  el.title = title ?? '';
}

function setProgress() {
  const d = music.duration;
  const t = music.currentTime;
  $('progress').style.width = d ? `${Math.min(100, (t / d) * 100)}%` : '0';
  $('time').textContent = fmt(t);
  $('duration').textContent = d ? fmt(d) : '0:00';
}

function renderState() {
  $('state').textContent = last.paused ? 'Пауза' : announcing ? 'Объявление' : last.kind && last.kind !== 'MUSIC' ? 'Рекламная пауза' : 'Сейчас играет';
  $('chip').textContent = announcing ? 'музыка приглушена' : '';
}

radio.on('ui:status', (s) => {
  if (s.locationName) $('location').textContent = s.locationName;
  const conn = $('conn');
  conn.className = `badge ${s.configured ? s.connection : ''}`;
  conn.innerHTML = s.configured ? `<span class="dot"></span>${CONN[s.connection as keyof typeof CONN]}` : '';
  $('cache').textContent = s.cache.total ? `${s.cache.ready} / ${s.cache.total}` : '—';
  $('error').textContent = s.lastError;
  last = { paused: s.paused, kind: s.nowPlaying?.kind ?? null };
  renderState();
  if (!s.configured) showSettings(true);
});

function showSettings(show: boolean) {
  $('settings').hidden = !show;
}

$<HTMLFormElement>('settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const serverUrl = $<HTMLInputElement>('serverUrl').value;
  const token = $<HTMLInputElement>('token').value;
  const msg = $('saveMsg');
  msg.classList.remove('err');
  msg.textContent = 'Подключение…';
  const r = await radio.saveConfig({ serverUrl, token });
  msg.textContent = r.ok ? `Подключено${r.error ? `. ${r.error}` : ''}` : r.error;
  msg.classList.toggle('err', !r.ok);
  if (r.ok) setTimeout(() => showSettings(false), r.error ? 4000 : 800);
});
$('quit').addEventListener('click', () => confirm('Остановить музыку и закрыть плеер?') && radio.quit());
$('closeSettings').addEventListener('click', () => showSettings(false));

// Ctrl+Shift+S — настройки (скрыты от сотрудников точки)
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') showSettings($('settings').hidden);
});

void radio.getConfig().then((c: { serverUrl: string; token: string } | null) => {
  $<HTMLInputElement>('serverUrl').value = c?.serverUrl ?? 'https://radio.gradusy24.kz';
  $<HTMLInputElement>('token').value = c?.token ?? '';
});
setInterval(() => {
  if (music.src && !music.paused) setProgress();
}, 500);
music.addEventListener('loadedmetadata', setProgress);
radio.ready();
