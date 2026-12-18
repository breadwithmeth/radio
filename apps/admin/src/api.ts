// В проде админку раздаёт сам сервер, поэтому по умолчанию API — тот же домен
export const API_URL: string = import.meta.env.VITE_API_URL ?? '';

export const getToken = () => localStorage.getItem('adminToken') ?? '';
export const setToken = (t: string) => localStorage.setItem('adminToken', t);

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${getToken()}` };
  if (init.body && !(init.body instanceof FormData)) headers['content-type'] = 'application/json';
  const res = await fetch(`${API_URL}/api${path}`, { ...init, headers: { ...headers, ...(init.headers as object) } });
  if (res.status === 401) {
    localStorage.removeItem('adminToken');
    location.reload();
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = body.issues?.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('\n') ?? body.error ?? res.statusText;
    alert(`Ошибка: ${msg}`);
    throw new Error(msg);
  }
  return res.json();
}

export const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const fileUrl = (hash: string) => `${API_URL}/files/${hash}.mp3`;

export interface Group { id: string; name: string }
export interface Track { id: string; title: string; artist: string | null; kind: 'MUSIC' | 'AD' | 'JINGLE'; hash: string; durationMs: number; createdAt: string; fileMissing?: boolean }
export interface Playlist { id: string; name: string; shuffle: boolean; items: { trackId: string }[] }
export interface Location {
  id: string; name: string; address: string | null; groupId: string | null; token: string; volume: number;
  defaultPlaylistId: string | null; lastSeenAt: string | null; live: LiveStatus | null;
}
export interface LiveStatus {
  online: boolean; updatedAt: string; volume: number; paused: boolean; manifestVersion: string | null;
  nowPlaying: { title: string; kind: string; startedAt: string } | null; cache: { ready: number; total: number }; appVersion: string;
}
export interface Schedule {
  id: string; name: string; playlistId: string; locationId: string | null; groupId: string | null;
  daysMask: number; startMinute: number; endMinute: number; priority: number; enabled: boolean;
}
export interface Campaign {
  id: string; name: string; enabled: boolean; startsAt: string | null; endsAt: string | null; daysMask: number;
  startMinute: number; endMinute: number; mode: 'INTERVAL_TRACKS' | 'INTERVAL_MINUTES' | 'FIXED_TIMES';
  everyN: number | null; atTimes: number[]; maxPerHour: number | null; priority: number;
  tracks: { trackId: string }[]; targets: { locationId: string | null; groupId: string | null }[];
}
