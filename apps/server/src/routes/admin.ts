import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createWriteStream, existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { filePath, ingestAudio } from '../audio.js';
import { getLiveStatuses, notifyManifestChanged, sendCommand } from '../realtime.js';

const minute = z.number().int().min(0).max(1439);
const daysMask = z.number().int().min(0).max(127);

const LocationBody = z.object({
  name: z.string().min(1),
  address: z.string().nullish(),
  groupId: z.string().nullish(),
  defaultPlaylistId: z.string().nullish(),
  volume: z.number().int().min(0).max(100).optional(),
});

const ScheduleBody = z.object({
  name: z.string().min(1),
  playlistId: z.string(),
  locationId: z.string().nullish(),
  groupId: z.string().nullish(),
  daysMask,
  startMinute: minute,
  endMinute: minute,
  priority: z.number().int().default(0),
  enabled: z.boolean().default(true),
});

const CampaignBody = z
  .object({
    name: z.string().min(1),
    enabled: z.boolean().default(true),
    startsAt: z.coerce.date().nullish(),
    endsAt: z.coerce.date().nullish(),
    daysMask,
    startMinute: minute,
    endMinute: minute,
    mode: z.enum(['INTERVAL_TRACKS', 'INTERVAL_MINUTES', 'FIXED_TIMES']),
    everyN: z.number().int().positive().nullish(),
    atTimes: z.array(minute).default([]),
    maxPerHour: z.number().int().positive().nullish(),
    priority: z.number().int().default(0),
    trackIds: z.array(z.string()).min(1),
    locationIds: z.array(z.string()).default([]),
    groupIds: z.array(z.string()).default([]),
  })
  .refine((c) => (c.mode === 'FIXED_TIMES' ? c.atTimes.length > 0 : !!c.everyN), {
    message: 'Для интервальной кампании нужен everyN, для фиксированной — atTimes',
  });

const CommandBody = z.discriminatedUnion('type', [
  z.object({ type: z.literal('volume'), value: z.number().int().min(0).max(100) }),
  z.object({ type: z.literal('skip') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('resync') }),
  z.object({ type: z.literal('announce'), trackId: z.string() }),
]);

const newToken = () => randomBytes(12).toString('base64url');

export async function adminRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    if (req.headers.authorization !== `Bearer ${env.adminToken}`) return reply.code(401).send({ error: 'unauthorized' });
  });

  // Любое изменение контента — плееры перезапрашивают манифест
  app.addHook('onResponse', async (req, reply) => {
    if (req.method !== 'GET' && reply.statusCode < 400 && !req.url.includes('/command')) notifyManifestChanged();
  });

  // ---------- Группы ----------
  app.get('/groups', () => prisma.group.findMany({ orderBy: { name: 'asc' } }));
  app.post('/groups', (req) => prisma.group.create({ data: z.object({ name: z.string().min(1) }).parse(req.body) }));
  app.delete<{ Params: { id: string } }>('/groups/:id', (req) => prisma.group.delete({ where: { id: req.params.id } }));

  // ---------- Точки ----------
  app.get('/locations', async () => {
    const list = await prisma.location.findMany({ orderBy: { name: 'asc' }, include: { group: true } });
    const live = getLiveStatuses();
    return list.map((l) => ({ ...l, live: live[l.id] ?? null }));
  });
  app.post('/locations', (req) => prisma.location.create({ data: { ...LocationBody.parse(req.body), token: newToken() } }));
  app.patch<{ Params: { id: string } }>('/locations/:id', async (req) => {
    const data = LocationBody.partial().parse(req.body);
    const loc = await prisma.location.update({ where: { id: req.params.id }, data });
    if (data.volume != null) sendCommand(loc.id, { type: 'volume', value: data.volume });
    return loc;
  });
  app.post<{ Params: { id: string } }>('/locations/:id/token', (req) =>
    prisma.location.update({ where: { id: req.params.id }, data: { token: newToken() } }),
  );
  app.delete<{ Params: { id: string } }>('/locations/:id', (req) => prisma.location.delete({ where: { id: req.params.id } }));

  /** Команды плееру: громкость, пропуск, пауза, срочное объявление */
  app.post<{ Params: { id: string } }>('/locations/:id/command', async (req, reply) => {
    const cmd = CommandBody.parse(req.body);
    const ids = req.params.id === 'all' ? (await prisma.location.findMany({ select: { id: true } })).map((l) => l.id) : [req.params.id];
    if (cmd.type === 'announce') {
      const t = await prisma.track.findUnique({ where: { id: cmd.trackId } });
      if (!t) return reply.code(404).send({ error: 'track not found' });
      ids.forEach((id) => sendCommand(id, { type: 'announce', trackId: t.id, hash: t.hash, fileUrl: `/files/${t.hash}.mp3` }));
    } else {
      if (cmd.type === 'volume') await prisma.location.updateMany({ where: { id: { in: ids } }, data: { volume: cmd.value } });
      ids.forEach((id) => sendCommand(id, cmd));
    }
    return { sent: ids.length };
  });

  // ---------- Треки ----------
  app.get('/tracks', async () => {
    const tracks = await prisma.track.findMany({ orderBy: { createdAt: 'desc' } });
    return tracks.map((t) => ({ ...t, fileMissing: !existsSync(filePath(t.hash)) }));
  });

  /** multipart: поля kind, artist (опционально) и один или несколько файлов */
  app.post('/tracks', async (req) => {
    const fields: Record<string, string> = {};
    const saved: { file: string; name: string }[] = [];
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'radio-upload-'));
    try {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          const file = path.join(tmpDir, `${saved.length}-${path.basename(part.filename)}`);
          await pipeline(part.file, createWriteStream(file));
          saved.push({ file, name: part.filename });
        } else fields[part.fieldname] = String(part.value);
      }
      const kind = z.enum(['MUSIC', 'AD', 'JINGLE']).parse(fields.kind ?? 'MUSIC');
      const created = [];
      for (const s of saved) {
        const title = fields.title && saved.length === 1 ? fields.title : s.name.replace(/\.[^.]+$/, '');
        created.push(await ingestAudio(s.file, { title, artist: fields.artist || null, kind }));
      }
      return created;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
  app.patch<{ Params: { id: string } }>('/tracks/:id', (req) =>
    prisma.track.update({
      where: { id: req.params.id },
      data: z.object({ title: z.string().min(1), artist: z.string().nullish(), kind: z.enum(['MUSIC', 'AD', 'JINGLE']) }).partial().parse(req.body),
    }),
  );
  app.delete<{ Params: { id: string } }>('/tracks/:id', async (req) => {
    const t = await prisma.track.delete({ where: { id: req.params.id } });
    await fs.rm(filePath(t.hash), { force: true });
    return t;
  });

  // ---------- Плейлисты ----------
  app.get('/playlists', () =>
    prisma.playlist.findMany({ orderBy: { name: 'asc' }, include: { items: { orderBy: { position: 'asc' }, select: { trackId: true } } } }),
  );
  app.post('/playlists', (req) =>
    prisma.playlist.create({ data: z.object({ name: z.string().min(1), shuffle: z.boolean().default(true) }).parse(req.body) }),
  );
  app.patch<{ Params: { id: string } }>('/playlists/:id', (req) =>
    prisma.playlist.update({
      where: { id: req.params.id },
      data: z.object({ name: z.string().min(1), shuffle: z.boolean() }).partial().parse(req.body),
    }),
  );
  /** Полная замена состава плейлиста */
  app.put<{ Params: { id: string } }>('/playlists/:id/items', async (req) => {
    const { trackIds } = z.object({ trackIds: z.array(z.string()) }).parse(req.body);
    const uniq = [...new Set(trackIds)];
    await prisma.$transaction([
      prisma.playlistItem.deleteMany({ where: { playlistId: req.params.id } }),
      prisma.playlistItem.createMany({ data: uniq.map((trackId, position) => ({ playlistId: req.params.id, trackId, position })) }),
    ]);
    return { count: uniq.length };
  });
  app.delete<{ Params: { id: string } }>('/playlists/:id', (req) => prisma.playlist.delete({ where: { id: req.params.id } }));

  // ---------- Расписание ----------
  app.get('/schedules', () => prisma.schedule.findMany({ orderBy: [{ priority: 'desc' }, { startMinute: 'asc' }] }));
  app.post('/schedules', (req) => prisma.schedule.create({ data: ScheduleBody.parse(req.body) }));
  app.patch<{ Params: { id: string } }>('/schedules/:id', (req) =>
    prisma.schedule.update({ where: { id: req.params.id }, data: ScheduleBody.partial().parse(req.body) }),
  );
  app.delete<{ Params: { id: string } }>('/schedules/:id', (req) => prisma.schedule.delete({ where: { id: req.params.id } }));

  // ---------- Рекламные кампании ----------
  const campaignInclude = { tracks: { orderBy: { position: 'asc' as const } }, targets: true };
  const campaignData = (b: z.infer<typeof CampaignBody>) => {
    const { trackIds, locationIds, groupIds, ...rest } = b;
    return {
      ...rest,
      tracks: { create: trackIds.map((trackId, position) => ({ trackId, position })) },
      targets: { create: [...locationIds.map((locationId) => ({ locationId })), ...groupIds.map((groupId) => ({ groupId }))] },
    };
  };
  app.get('/campaigns', () => prisma.adCampaign.findMany({ orderBy: { createdAt: 'desc' }, include: campaignInclude }));
  app.post('/campaigns', (req) => prisma.adCampaign.create({ data: campaignData(CampaignBody.parse(req.body)), include: campaignInclude }));
  app.put<{ Params: { id: string } }>('/campaigns/:id', async (req) => {
    const body = CampaignBody.parse(req.body);
    const [, , updated] = await prisma.$transaction([
      prisma.adCampaignTrack.deleteMany({ where: { campaignId: req.params.id } }),
      prisma.adTarget.deleteMany({ where: { campaignId: req.params.id } }),
      prisma.adCampaign.update({ where: { id: req.params.id }, data: campaignData(body), include: campaignInclude }),
    ]);
    return updated;
  });
  app.patch<{ Params: { id: string } }>('/campaigns/:id', (req) =>
    prisma.adCampaign.update({ where: { id: req.params.id }, data: z.object({ enabled: z.boolean() }).parse(req.body) }),
  );
  app.delete<{ Params: { id: string } }>('/campaigns/:id', (req) => prisma.adCampaign.delete({ where: { id: req.params.id } }));

  // ---------- Отчёты ----------
  const ReportQuery = z.object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    locationId: z.string().optional(),
    campaignId: z.string().optional(),
    source: z.enum(['MUSIC', 'AD', 'ANNOUNCE']).optional(),
  });

  /** Сводка: сколько раз каждый трек/кампания прозвучали на каждой точке */
  app.get('/reports/summary', async (req) => {
    const q = ReportQuery.parse(req.query);
    const rows = await prisma.playLog.groupBy({
      by: ['locationId', 'trackId', 'campaignId', 'source'],
      where: {
        startedAt: { gte: q.from, lt: q.to },
        locationId: q.locationId,
        campaignId: q.campaignId,
        source: q.source,
      },
      _count: { _all: true },
      _sum: { playedMs: true },
    });
    return rows.map((r) => ({ ...r, plays: r._count._all, playedMs: r._sum.playedMs ?? 0 }));
  });

  /** Детальный журнал выходов в CSV — для отправки рекламодателю */
  app.get('/reports/plays.csv', async (req, reply) => {
    const q = ReportQuery.parse(req.query);
    const logs = await prisma.playLog.findMany({
      where: { startedAt: { gte: q.from, lt: q.to }, locationId: q.locationId, campaignId: q.campaignId, source: q.source },
      include: { location: true, track: true, campaign: true },
      orderBy: { startedAt: 'asc' },
      take: 200_000,
    });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Время', 'Точка', 'Тип', 'Кампания', 'Трек', 'Длительность, с', 'Полностью'].map(esc).join(';'),
      ...logs.map((l) =>
        [l.startedAt.toISOString(), l.location.name, l.source, l.campaign?.name, l.track.title, Math.round(l.playedMs / 1000), l.completed ? 'да' : 'нет']
          .map(esc)
          .join(';'),
      ),
    ];
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="plays.csv"');
    return '﻿' + lines.join('\n');
  });
}
