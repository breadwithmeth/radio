import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, powerSaveBlocker } from 'electron';
import { io, type Socket } from 'socket.io-client';
import { activePlaylistId, createEngineState, nextItem, type EngineState, type Manifest, type ManifestTrack, type PlayerCommand, type PlayerStatus } from '@radio/core';
import { appendLog, flushLogs } from './logs';
import { cachePath, readJson, writeJson, type Config } from './store';
import { cached, cleanupCache, download, downloadAll, fetchManifest, scanCache } from './sync';

// Музыка должна стартовать без клика пользователя
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// Второй запуск только показывает окно первого и не должен сам начинать играть
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

const SYNC_INTERVAL = 10 * 60_000;
const LOG_FLUSH_INTERVAL = 60_000;
const IDLE_RETRY = 30_000;

let win: BrowserWindow | null = null;
let quitting = false;
let cfg: Config | null = null;
let manifest: Manifest | null = null;
let engine: EngineState = createEngineState();
let socket: Socket | null = null;
let volume = 70;
let paused = false;
let connection: 'online' | 'offline' | 'unauthorized' = 'offline';
let lastError = '';
let idleTimer: NodeJS.Timeout | null = null;
/** Сколько треков подряд не смогли заиграть — чтобы не «пролистывать» плейлист вхолостую */
let failStreak = 0;

interface Current {
  logId: string;
  track: ManifestTrack;
  source: 'MUSIC' | 'AD';
  campaignId: string | null;
  playlistId: string | null;
  startedAt: Date;
}
let current: Current | null = null;
let announceKeep = new Set<string>();

const send = (ch: string, payload?: unknown) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(ch, payload);
};

// ---------------- Состояние для UI и сервера ----------------

function status(): PlayerStatus {
  return {
    nowPlaying: current ? { trackId: current.track.id, title: current.track.title, kind: current.track.kind, startedAt: current.startedAt.toISOString() } : null,
    volume,
    paused,
    manifestVersion: manifest?.version ?? null,
    cache: { ready: manifest?.tracks.filter((t) => cached.has(t.hash)).length ?? 0, total: manifest?.tracks.length ?? 0 },
    appVersion: app.getVersion(),
  };
}

function pushStatus() {
  const st = status();
  send('ui:status', { ...st, connection, lastError, locationName: manifest?.location.name ?? null, configured: !!cfg });
  if (socket?.connected) socket.emit('status', st);
}

// ---------------- Воспроизведение ----------------

function playNext() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  if (!manifest || paused) return;

  // Файл могли удалить с диска — такой трек считаем не скачанным и докачиваем
  const isAvailable = (t: ManifestTrack) => {
    if (!cached.has(t.hash)) return false;
    if (fs.existsSync(cachePath(t.hash))) return true;
    cached.delete(t.hash);
    scheduleResync();
    return false;
  };
  const r = nextItem(manifest, engine, { now: new Date(), isAvailable });
  engine = r.state;
  writeJson('engine.json', engine);

  if (!r.item) {
    current = null;
    send('player:stop');
    pushStatus();
    idleTimer = setTimeout(playNext, IDLE_RETRY); // ждём расписания или докачки
    return;
  }
  const { track, source, campaignId, playlistId } = r.item;
  current = { logId: randomUUID(), track, source, campaignId, playlistId, startedAt: new Date() };
  sendPlay();
  pushStatus();
}

function sendPlay() {
  if (!current) return;
  send('player:play', { id: current.logId, url: pathToFileURL(cachePath(current.track.hash)).href, title: current.track.title, kind: current.track.kind });
}

let resyncTimer: NodeJS.Timeout | null = null;
function scheduleResync() {
  if (resyncTimer) return;
  resyncTimer = setTimeout(() => {
    resyncTimer = null;
    void sync();
  }, 5_000);
}

function finishCurrent(playedMs: number, completed: boolean) {
  if (!current) return;
  appendLog({
    id: current.logId,
    trackId: current.track.id,
    campaignId: current.campaignId,
    source: current.source,
    startedAt: current.startedAt.toISOString(),
    playedMs: Math.round(playedMs),
    completed,
  });
  current = null;
}

ipcMain.on('player:ended', (_e, { id, playedMs, completed, failed }: { id: string; playedMs: number; completed: boolean; failed: boolean }) => {
  // Запоздалое событие от уже сменившегося трека — игнорируем, иначе треки начинают пролистываться
  if (!current || id !== current.logId) return;
  if (failed && playedMs < 1000) {
    // Трек не заиграл: в отчёты не пишем, файл считаем битым и перекачиваем
    const hash = current.track.hash;
    current = null;
    cached.delete(hash);
    fs.rmSync(cachePath(hash), { force: true });
    scheduleResync();
    failStreak++;
    lastError = 'Не удалось воспроизвести файл — перекачиваем.';
  } else {
    finishCurrent(playedMs, completed);
    failStreak = 0;
  }
  if (failStreak >= 3) {
    // Несколько ошибок подряд — делаем паузу, а не перебираем весь плейлист
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(playNext, Math.min(60_000, failStreak * 2_000));
    pushStatus();
    return;
  }
  playNext();
});

ipcMain.on('announce:ended', (_e, a: { trackId: string; startedAt: string; playedMs: number; completed: boolean }) => {
  appendLog({ id: randomUUID(), trackId: a.trackId, campaignId: null, source: 'ANNOUNCE', startedAt: a.startedAt, playedMs: Math.round(a.playedMs), completed: a.completed });
});

async function handleCommand(cmd: PlayerCommand) {
  switch (cmd.type) {
    case 'volume':
      volume = cmd.value;
      send('player:volume', volume);
      writeJson('volume.json', volume);
      break;
    case 'skip':
      send('player:skip'); // renderer ответит player:ended с completed=false
      break;
    case 'pause':
      paused = true;
      send('player:pause');
      break;
    case 'resume':
      paused = false;
      if (current) send('player:resume');
      else playNext();
      break;
    case 'resync':
      void sync();
      break;
    case 'announce':
      if (!cfg) return;
      try {
        await download(cfg, cmd.fileUrl, cmd.hash);
        announceKeep.add(cmd.hash);
        send('player:announce', { url: pathToFileURL(cachePath(cmd.hash)).href, trackId: cmd.trackId });
      } catch (e) {
        lastError = `Объявление: ${(e as Error).message}`;
      }
      break;
  }
  pushStatus();
}

// ---------------- Синхронизация ----------------

let syncing: Promise<boolean> | null = null;
let syncQueued = false;
/**
 * Получает свежий манифест и сразу применяет его. Докачка файлов идёт отдельно (downloadMissing),
 * чтобы долгая загрузка не задерживала изменения расписания и рекламы.
 * Возвращает true, если удалось получить манифест (сервер доступен и токен верный).
 */
function sync(): Promise<boolean> {
  if (!cfg) return Promise.resolve(false);
  if (syncing) {
    syncQueued = true; // изменение пришло во время запроса — повторим сразу после
    return syncing;
  }
  syncing = doSync();
  return syncing;
}

async function doSync(): Promise<boolean> {
  if (!cfg) return false;
  try {
    let m: Manifest;
    try {
      m = await fetchManifest(cfg);
    } catch (e) {
      lastError = `Нет связи с сервером: ${(e as Error).message}`;
      return false;
    }
    if (lastError.startsWith('Нет связи')) lastError = '';
    if (m.version !== manifest?.version) {
      manifest = m;
      writeJson('manifest.json', m);
      if (m.location.volume !== volume) await handleCommand({ type: 'volume', value: m.location.volume });
      enforceSchedule();
    }
    if (!m.tracks.length) lastError = 'Для точки нет треков: назначьте ей плейлист с музыкой в админке.';
    void downloadMissing();
    if (!current && !paused) playNext();
    return true;
  } finally {
    syncing = null;
    pushStatus();
    if (syncQueued) {
      syncQueued = false;
      void sync();
    }
  }
}

let downloading = false;
let downloadQueued = false;
async function downloadMissing() {
  if (!cfg || !manifest) return;
  if (downloading) {
    downloadQueued = true;
    return;
  }
  downloading = true;
  try {
    const m = manifest;
    const { failed, firstError } = await downloadAll(cfg, m, () => {
      pushStatus();
      if (!current && !paused) playNext(); // первый трек готов — начинаем играть
    });
    if (m !== manifest) return; // пока качали, пришёл новый манифест — им займётся следующий проход
    await cleanupCache(m, announceKeep);
    if (m.tracks.length) lastError = failed ? `Не скачано ${failed} из ${m.tracks.length} файлов (${firstError}). Остальное играет.` : '';
    if (!current && !paused) playNext();
  } catch (e) {
    lastError = `Загрузка файлов: ${(e as Error).message}`;
  } finally {
    downloading = false;
    pushStatus();
    if (downloadQueued) {
      downloadQueued = false;
      void downloadMissing();
    }
  }
}

/**
 * Если по расписанию сейчас должен играть другой плейлист (или тишина), а играет музыка
 * из прежнего — плавно завершаем трек, не дожидаясь его конца. Рекламу не прерываем.
 */
function enforceSchedule() {
  if (!manifest || !current || paused || current.source !== 'MUSIC') return;
  if (activePlaylistId(manifest, new Date()) !== current.playlistId) send('player:skip');
}

function connect() {
  socket?.disconnect();
  if (!cfg) return;
  socket = io(`${cfg.serverUrl}/player`, { auth: { token: cfg.token }, reconnectionDelayMax: 30_000 });
  socket.on('connect', () => {
    connection = 'online';
    pushStatus();
    void sync();
    void flushLogs(cfg!);
  });
  socket.on('disconnect', () => {
    connection = 'offline';
    pushStatus();
  });
  socket.on('connect_error', (e) => {
    connection = e.message === 'unauthorized' ? 'unauthorized' : 'offline';
    pushStatus();
  });
  socket.on('command', (cmd: PlayerCommand) => void handleCommand(cmd));
  socket.on('manifest:changed', () => void sync());
}

// ---------------- Окно и запуск ----------------

ipcMain.handle('config:get', () => cfg);
ipcMain.handle('config:save', async (_e, c: Config) => {
  cfg = { serverUrl: c.serverUrl.trim().replace(/\/+$/, ''), token: c.token.trim() };
  writeJson('config.json', cfg);
  connect();
  const ok = await sync();
  return { ok, error: lastError };
});
ipcMain.on('ui:ready', () => {
  send('player:volume', volume);
  pushStatus();
  if (current && !paused) sendPlay();
});
ipcMain.on('app:quit', () => {
  quitting = true;
  app.quit();
});

function createWindow() {
  win = new BrowserWindow({
    width: 520,
    height: 340,
    useContentSize: true,
    minWidth: 440,
    minHeight: 340,
    autoHideMenuBar: true,
    title: 'Радио точек',
    backgroundColor: '#fbfbf8',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  void win.loadFile(path.join(__dirname, 'index.html'));
  // Сотрудник не должен случайно выключить музыку: закрытие окна только сворачивает его
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.minimize();
    }
  });
}

app.on('second-instance', () => {
  win?.restore();
  win?.focus();
});

app.whenReady().then(() => {
  if (!primary) return;
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  powerSaveBlocker.start('prevent-app-suspension');

  scanCache();
  cfg = readJson<Config>('config.json');
  manifest = readJson<Manifest>('manifest.json'); // офлайн-старт с последним манифестом
  engine = readJson<EngineState>('engine.json') ?? createEngineState();
  volume = readJson<number>('volume.json') ?? manifest?.location.volume ?? 70;

  createWindow();
  if (cfg) connect();
  if (manifest) playNext();

  setInterval(() => void sync(), SYNC_INTERVAL);
  setInterval(() => cfg && void flushLogs(cfg), LOG_FLUSH_INTERVAL);
  setInterval(pushStatus, 30_000);
  setInterval(enforceSchedule, 15_000); // окно расписания закончилось — музыка останавливается вовремя
});

app.on('before-quit', () => {
  quitting = true;
});
