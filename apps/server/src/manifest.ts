import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type { Manifest } from '@radio/core';
import { filePath } from './audio.js';
import { prisma } from './db.js';

/** Специфичность: настройки точки важнее группы, группа важнее общих */
const spec = (s: { locationId: string | null; groupId: string | null }) => (s.locationId ? 2 : s.groupId ? 1 : 0);

export async function buildManifest(locationId: string): Promise<Manifest> {
  const loc = await prisma.location.findUniqueOrThrow({ where: { id: locationId } });
  const scope = [{ locationId: null, groupId: null }, { locationId: loc.id }, ...(loc.groupId ? [{ groupId: loc.groupId }] : [])];

  const schedules = await prisma.schedule.findMany({ where: { enabled: true, OR: scope } });
  const now = new Date();
  const campaigns = await prisma.adCampaign.findMany({
    where: {
      enabled: true,
      AND: [
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        { OR: [{ targets: { none: {} } }, { targets: { some: { OR: [{ locationId: loc.id }, ...(loc.groupId ? [{ groupId: loc.groupId }] : [])] } } }] },
      ],
    },
    include: { tracks: { orderBy: { position: 'asc' } } },
  });

  const playlistIds = new Set(schedules.map((s) => s.playlistId));
  if (loc.defaultPlaylistId) playlistIds.add(loc.defaultPlaylistId);
  const playlists = await prisma.playlist.findMany({
    where: { id: { in: [...playlistIds] } },
    include: { items: { orderBy: { position: 'asc' } } },
  });

  const trackIds = new Set<string>();
  playlists.forEach((p) => p.items.forEach((i) => trackIds.add(i.trackId)));
  campaigns.forEach((c) => c.tracks.forEach((t) => trackIds.add(t.trackId)));
  // трек без файла в хранилище плеер всё равно не скачает — не отдаём его вовсе
  const tracks = (await prisma.track.findMany({ where: { id: { in: [...trackIds] } } })).filter((t) => fs.existsSync(filePath(t.hash)));
  const present = new Set(tracks.map((t) => t.id));

  const body: Omit<Manifest, 'version' | 'generatedAt'> = {
    location: { id: loc.id, name: loc.name, volume: loc.volume },
    fallbackPlaylistId: loc.defaultPlaylistId,
    tracks: tracks.map((t) => ({
      id: t.id, title: t.title, artist: t.artist, kind: t.kind, hash: t.hash, durationMs: t.durationMs, url: `/files/${t.hash}.mp3`,
    })),
    playlists: playlists.map((p) => ({ id: p.id, name: p.name, shuffle: p.shuffle, trackIds: p.items.map((i) => i.trackId).filter((id) => present.has(id)) })),
    schedules: schedules.map((s) => ({
      id: s.id, playlistId: s.playlistId, daysMask: s.daysMask, startMinute: s.startMinute, endMinute: s.endMinute,
      priority: s.priority * 10 + spec(s),
    })),
    campaigns: campaigns.map((c) => ({
      id: c.id, name: c.name, startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null,
      daysMask: c.daysMask, startMinute: c.startMinute, endMinute: c.endMinute, mode: c.mode, everyN: c.everyN,
      atTimes: c.atTimes, maxPerHour: c.maxPerHour, priority: c.priority, trackIds: c.tracks.map((t) => t.trackId).filter((id) => present.has(id)),
    })),
  };
  const version = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { version, generatedAt: now.toISOString(), ...body };
}
