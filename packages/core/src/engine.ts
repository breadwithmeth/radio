import type { Manifest, ManifestCampaign, ManifestTrack, TimeWindow } from './types.js';

/**
 * Движок выбора следующего трека. Работает полностью локально (офлайн) по манифесту.
 * Детерминирован при заданных now и rng — удобно тестировать.
 */

const FIXED_GRACE_MINUTES = 15; // сколько минут после заданного времени ролик ещё можно «догнать»
const MAX_ADS_IN_ROW = 3;
const HOUR = 60 * 60 * 1000;

export interface EngineState {
  /** Счётчики по кампаниям: сколько музыкальных треков и когда был последний выход */
  campaigns: Record<string, { tracks: number; lastAt: number }>;
  /** Время выходов по кампаниям за последний час (для maxPerHour) */
  adHistory: Record<string, number[]>;
  /** `${campaignId}:${minute}` -> 'YYYY-MM-DD', когда фиксированный выход уже был */
  firedFixed: Record<string, string>;
  /** Позиция в плейлистах */
  cursors: Record<string, { order: string[]; index: number }>;
  /** Ротация роликов внутри кампании */
  adRotation: Record<string, number>;
  adsInRow: number;
  lastTrackId: string | null;
}

export interface NextItem {
  track: ManifestTrack;
  source: 'MUSIC' | 'AD';
  campaignId: string | null;
  playlistId: string | null;
}

export function createEngineState(): EngineState {
  return { campaigns: {}, adHistory: {}, firedFixed: {}, cursors: {}, adRotation: {}, adsInRow: 0, lastTrackId: null };
}

export function dayIndex(d: Date): number {
  return (d.getDay() + 6) % 7; // 0 = понедельник
}

export function minuteOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function inWindow(w: TimeWindow, now: Date): boolean {
  const m = minuteOfDay(now);
  let day = dayIndex(now);
  let inTime: boolean;
  if (w.startMinute === w.endMinute) inTime = true; // круглосуточно
  else if (w.startMinute < w.endMinute) inTime = m >= w.startMinute && m < w.endMinute;
  else {
    inTime = m >= w.startMinute || m < w.endMinute;
    // хвост окна после полуночи относится к предыдущему дню
    if (m < w.endMinute) day = (day + 6) % 7;
  }
  return inTime && (w.daysMask & (1 << day)) !== 0;
}

function campaignActive(c: ManifestCampaign, now: Date): boolean {
  if (c.startsAt && now < new Date(c.startsAt)) return false;
  if (c.endsAt && now > new Date(c.endsAt)) return false;
  return c.trackIds.length > 0 && inWindow(c, now);
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export interface EngineOptions {
  now: Date;
  rng?: () => number;
  /** Трек доступен для воспроизведения (например, файл уже в кэше) */
  isAvailable?: (track: ManifestTrack) => boolean;
}

export function activePlaylistId(m: Manifest, now: Date): string | null {
  const active = m.schedules.filter((s) => inWindow(s, now)).sort((a, b) => b.priority - a.priority);
  return active[0]?.playlistId ?? m.fallbackPlaylistId;
}

/** Возвращает следующий элемент и новое состояние (исходное не мутируется). */
export function nextItem(m: Manifest, prev: EngineState, opts: EngineOptions): { item: NextItem | null; state: EngineState } {
  const state: EngineState = structuredClone(prev);
  const { now } = opts;
  const t = now.getTime();
  const rng = opts.rng ?? Math.random;
  const ok = opts.isAvailable ?? (() => true);
  const tracks = new Map(m.tracks.map((tr) => [tr.id, tr]));
  const playable = (id: string) => {
    const tr = tracks.get(id);
    return tr && ok(tr) ? tr : null;
  };

  // чистим историю старше часа
  for (const id of Object.keys(state.adHistory)) {
    state.adHistory[id] = state.adHistory[id]!.filter((x) => t - x < HOUR);
  }

  const active = m.campaigns.filter((c) => campaignActive(c, now)).sort((a, b) => b.priority - a.priority);
  for (const c of active) state.campaigns[c.id] ??= { tracks: 0, lastAt: t };

  const underHourLimit = (c: ManifestCampaign) =>
    c.maxPerHour == null || (state.adHistory[c.id]?.length ?? 0) < c.maxPerHour;

  const pickAd = (c: ManifestCampaign): ManifestTrack | null => {
    const ids = c.trackIds;
    const start = state.adRotation[c.id] ?? 0;
    for (let i = 0; i < ids.length; i++) {
      const idx = (start + i) % ids.length;
      const tr = playable(ids[idx]!);
      if (tr) {
        state.adRotation[c.id] = idx + 1;
        return tr;
      }
    }
    return null;
  };

  const playAd = (c: ManifestCampaign, tr: ManifestTrack): NextItem => {
    state.campaigns[c.id] = { tracks: 0, lastAt: t };
    (state.adHistory[c.id] ??= []).push(t);
    state.adsInRow++;
    state.lastTrackId = tr.id;
    return { track: tr, source: 'AD', campaignId: c.id, playlistId: null };
  };

  if (state.adsInRow < MAX_ADS_IN_ROW) {
    // 1. Выходы в фиксированное время — высший приоритет, лимит в час не учитываем
    const minute = minuteOfDay(now);
    const today = dateKey(now);
    for (const c of active) {
      if (c.mode !== 'FIXED_TIMES') continue;
      for (const at of c.atTimes) {
        const key = `${c.id}:${at}`;
        if (minute >= at && minute < at + FIXED_GRACE_MINUTES && state.firedFixed[key] !== today) {
          const tr = pickAd(c);
          if (tr) {
            state.firedFixed[key] = today;
            return { item: playAd(c, tr), state };
          }
        }
      }
    }

    // 2. Интервальные выходы
    for (const c of active) {
      if (!c.everyN || !underHourLimit(c)) continue;
      const cs = state.campaigns[c.id]!;
      const due =
        (c.mode === 'INTERVAL_TRACKS' && cs.tracks >= c.everyN) ||
        (c.mode === 'INTERVAL_MINUTES' && t - cs.lastAt >= c.everyN * 60_000);
      if (!due) continue;
      const tr = pickAd(c);
      if (tr) return { item: playAd(c, tr), state };
    }
  }

  // 3. Музыка
  const playlistId = activePlaylistId(m, now);
  const playlist = m.playlists.find((p) => p.id === playlistId);
  if (!playlist || playlist.trackIds.length === 0) return { item: null, state };

  let cur = state.cursors[playlist.id];
  const sameSet =
    cur && cur.order.length === playlist.trackIds.length && playlist.trackIds.every((id) => cur!.order.includes(id));
  if (!cur || !sameSet) cur = state.cursors[playlist.id] = { order: [], index: 0 };

  for (let attempts = 0; attempts < playlist.trackIds.length * 2 + 1; attempts++) {
    if (cur.index >= cur.order.length) {
      let order = playlist.shuffle ? shuffled(playlist.trackIds, rng) : playlist.trackIds.slice();
      // не повторяем последний трек на стыке циклов
      if (order.length > 1 && order[0] === state.lastTrackId) order.push(order.shift()!);
      cur.order = order;
      cur.index = 0;
    }
    const id = cur.order[cur.index++]!;
    const tr = playable(id);
    if (!tr) continue;
    state.adsInRow = 0;
    state.lastTrackId = tr.id;
    for (const c of Object.values(state.campaigns)) c.tracks++;
    return { item: { track: tr, source: 'MUSIC', campaignId: null, playlistId: playlist.id }, state };
  }
  return { item: null, state };
}
