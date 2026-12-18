import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { buildManifest } from '../manifest.js';

const LogBatch = z.object({
  logs: z
    .array(
      z.object({
        id: z.string().min(8),
        trackId: z.string(),
        campaignId: z.string().nullable(),
        source: z.enum(['MUSIC', 'AD', 'ANNOUNCE']),
        startedAt: z.coerce.date(),
        playedMs: z.number().int().min(0),
        completed: z.boolean(),
      }),
    )
    .max(5000),
});

export async function playerRoutes(app: FastifyInstance) {
  app.decorateRequest('locationId', '');
  app.addHook('onRequest', async (req, reply) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    const loc = token ? await prisma.location.findUnique({ where: { token }, select: { id: true } }) : null;
    if (!loc) return reply.code(401).send({ error: 'unauthorized' });
    req.locationId = loc.id;
  });

  app.get('/manifest', (req) => buildManifest(req.locationId));

  /** Пакетная отправка логов. Повторы с тем же id игнорируются. */
  app.post('/logs', async (req) => {
    const { logs } = LogBatch.parse(req.body);
    // треки/кампании могли быть удалены, пока плеер был офлайн — такие записи отбрасываем
    const trackIds = new Set(
      (await prisma.track.findMany({ where: { id: { in: [...new Set(logs.map((l) => l.trackId))] } }, select: { id: true } })).map((t) => t.id),
    );
    const campIds = new Set(
      (
        await prisma.adCampaign.findMany({
          where: { id: { in: [...new Set(logs.flatMap((l) => (l.campaignId ? [l.campaignId] : [])))] } },
          select: { id: true },
        })
      ).map((c) => c.id),
    );
    const data = logs
      .filter((l) => trackIds.has(l.trackId))
      .map((l) => ({ ...l, campaignId: l.campaignId && campIds.has(l.campaignId) ? l.campaignId : null, locationId: req.locationId }));
    const { count } = await prisma.playLog.createMany({ data, skipDuplicates: true });
    return { accepted: logs.length, inserted: count };
  });
}

declare module 'fastify' {
  interface FastifyRequest {
    locationId: string;
  }
}
