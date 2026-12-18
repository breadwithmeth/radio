import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngineState, inWindow, nextItem, type EngineState } from './engine.js';
import type { Manifest, ManifestTrack } from './types.js';

const tr = (id: string, kind: ManifestTrack['kind'] = 'MUSIC'): ManifestTrack => ({
  id, title: id, artist: null, kind, hash: id, durationMs: 180_000, url: `/files/${id}.mp3`,
});

const base = (): Manifest => ({
  version: '1', generatedAt: '', location: { id: 'L', name: 'L', volume: 70 }, fallbackPlaylistId: 'day',
  tracks: [tr('m1'), tr('m2'), tr('m3'), tr('n1'), tr('ad1', 'AD'), tr('ad2', 'AD'), tr('noon', 'AD')],
  playlists: [
    { id: 'day', name: 'День', shuffle: false, trackIds: ['m1', 'm2', 'm3'] },
    { id: 'night', name: 'Вечер', shuffle: false, trackIds: ['n1'] },
  ],
  schedules: [{ id: 's', playlistId: 'night', daysMask: 127, startMinute: 20 * 60, endMinute: 2 * 60, priority: 1 }],
  campaigns: [],
});

function run(m: Manifest, times: Date[], s: EngineState = createEngineState()) {
  const out: string[] = [];
  for (const now of times) {
    const r = nextItem(m, s, { now });
    s = r.state;
    out.push(r.item?.track.id ?? '-');
  }
  return { out, s };
}

const at = (h: number, min = 0) => new Date(2026, 11, 14, h, min); // понедельник

test('окна времени и через полночь', () => {
  const w = { daysMask: 1, startMinute: 22 * 60, endMinute: 60 }; // только понедельник
  assert.equal(inWindow(w, at(23)), true);
  assert.equal(inWindow(w, new Date(2026, 11, 15, 0, 30)), true); // вторник 00:30 — хвост понедельника
  assert.equal(inWindow(w, new Date(2026, 11, 15, 23)), false);
});

test('расписание переключает плейлист, иначе fallback', () => {
  const m = base();
  assert.deepEqual(run(m, [at(10), at(10), at(10), at(10)]).out, ['m1', 'm2', 'm3', 'm1']);
  assert.deepEqual(run(m, [at(21)]).out, ['n1']);
});

test('реклама каждые 2 трека с ротацией роликов', () => {
  const m = base();
  m.campaigns.push({
    id: 'c', name: 'c', startsAt: null, endsAt: null, daysMask: 127, startMinute: 0, endMinute: 0,
    mode: 'INTERVAL_TRACKS', everyN: 2, atTimes: [], maxPerHour: null, priority: 0, trackIds: ['ad1', 'ad2'],
  });
  const { out } = run(m, Array(8).fill(at(10)));
  assert.deepEqual(out, ['m1', 'm2', 'ad1', 'm3', 'm1', 'ad2', 'm2', 'm3']);
});

test('фиксированное время срабатывает один раз в день и в окне догоняния', () => {
  const m = base();
  m.campaigns.push({
    id: 'f', name: 'f', startsAt: null, endsAt: null, daysMask: 127, startMinute: 0, endMinute: 0,
    mode: 'FIXED_TIMES', everyN: null, atTimes: [12 * 60], maxPerHour: null, priority: 5, trackIds: ['noon'],
  });
  const { out } = run(m, [at(11, 59), at(12, 3), at(12, 6), at(12, 30)]);
  assert.deepEqual(out, ['m1', 'noon', 'm2', 'm3']);
});

test('лимит выходов в час и истёкшие кампании', () => {
  const m = base();
  m.campaigns.push({
    id: 'c', name: 'c', startsAt: null, endsAt: null, daysMask: 127, startMinute: 0, endMinute: 0,
    mode: 'INTERVAL_TRACKS', everyN: 1, atTimes: [], maxPerHour: 1, priority: 0, trackIds: ['ad1'],
  }, {
    id: 'old', name: 'old', startsAt: null, endsAt: '2020-01-01T00:00:00Z', daysMask: 127, startMinute: 0, endMinute: 0,
    mode: 'INTERVAL_TRACKS', everyN: 1, atTimes: [], maxPerHour: null, priority: 9, trackIds: ['ad2'],
  });
  const { out } = run(m, Array(6).fill(at(10)));
  assert.deepEqual(out, ['m1', 'ad1', 'm2', 'm3', 'm1', 'm2']);
});

test('недоступные (не скачанные) треки пропускаются', () => {
  const m = base();
  const r = nextItem(m, createEngineState(), { now: at(10), isAvailable: (t) => t.id !== 'm1' });
  assert.equal(r.item?.track.id, 'm2');
});
