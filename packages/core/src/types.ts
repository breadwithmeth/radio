export type TrackKind = 'MUSIC' | 'AD' | 'JINGLE';
export type AdMode = 'INTERVAL_TRACKS' | 'INTERVAL_MINUTES' | 'FIXED_TIMES';

export interface ManifestTrack {
  id: string;
  title: string;
  artist: string | null;
  kind: TrackKind;
  /** sha256 содержимого — имя файла в локальном кэше плеера */
  hash: string;
  durationMs: number;
  /** путь относительно сервера, например /files/<hash>.mp3 */
  url: string;
}

export interface ManifestPlaylist {
  id: string;
  name: string;
  shuffle: boolean;
  trackIds: string[];
}

/** Окно времени: минуты от начала суток. Если start > end — окно через полночь. */
export interface TimeWindow {
  /** Битовая маска дней: бит 0 = понедельник … бит 6 = воскресенье. 127 = все дни. */
  daysMask: number;
  startMinute: number;
  endMinute: number;
}

export interface ManifestSchedule extends TimeWindow {
  id: string;
  playlistId: string;
  /** Уже с учётом специфичности (точка > группа > все), чем больше — тем важнее */
  priority: number;
}

export interface ManifestCampaign extends TimeWindow {
  id: string;
  name: string;
  startsAt: string | null;
  endsAt: string | null;
  mode: AdMode;
  /** Для INTERVAL_TRACKS — каждые N треков, для INTERVAL_MINUTES — каждые N минут */
  everyN: number | null;
  /** Для FIXED_TIMES — минуты от начала суток */
  atTimes: number[];
  maxPerHour: number | null;
  priority: number;
  trackIds: string[];
}

export interface Manifest {
  version: string;
  generatedAt: string;
  location: { id: string; name: string; volume: number };
  fallbackPlaylistId: string | null;
  tracks: ManifestTrack[];
  playlists: ManifestPlaylist[];
  schedules: ManifestSchedule[];
  campaigns: ManifestCampaign[];
}

export type PlaySource = 'MUSIC' | 'AD' | 'ANNOUNCE';

export interface PlayLogEntry {
  /** uuid, сгенерированный плеером — для идемпотентной отправки */
  id: string;
  trackId: string;
  campaignId: string | null;
  source: PlaySource;
  startedAt: string;
  playedMs: number;
  completed: boolean;
}

export type PlayerCommand =
  | { type: 'volume'; value: number }
  | { type: 'skip' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'resync' }
  | { type: 'announce'; trackId: string; fileUrl: string; hash: string };

export interface PlayerStatus {
  nowPlaying: { trackId: string; title: string; kind: TrackKind; startedAt: string } | null;
  volume: number;
  paused: boolean;
  manifestVersion: string | null;
  cache: { ready: number; total: number };
  appVersion: string;
}
