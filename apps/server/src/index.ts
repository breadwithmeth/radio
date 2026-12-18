import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { env } from './env.js';
import { adminRoutes } from './routes/admin.js';
import { playerRoutes } from './routes/player.js';
import { setupRealtime } from './realtime.js';

const app = Fastify({ logger: { level: 'info' }, bodyLimit: 20 * 1024 * 1024 });

await fs.mkdir(env.storageDir, { recursive: true });
await app.register(cors, { origin: true });
await app.register(multipart, { limits: { fileSize: 300 * 1024 * 1024, files: 200 } });

// Аудиофайлы: имена = sha256, файлы неизменяемы → можно кэшировать навсегда
await app.register(fastifyStatic, {
  root: env.storageDir,
  prefix: '/files/',
  immutable: true,
  maxAge: '365d',
  allowedPath: (p) => /^\/?[a-f0-9]{64}\.mp3$/.test(p),
});

app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
  if (err instanceof ZodError) return reply.code(400).send({ error: 'validation', issues: err.issues });
  if ((err as { code?: string }).code === 'P2025') return reply.code(404).send({ error: 'not found' });
  app.log.error(err);
  return reply.code(err.statusCode ?? 500).send({ error: err.message });
});

app.get('/health', () => ({ ok: true }));

// Админка с того же домена: /, /assets/* (API, файлы и сокеты живут на /api, /files, /socket.io)
if (existsSync(env.adminDist)) {
  await app.register(fastifyStatic, { root: env.adminDist, prefix: '/', decorateReply: false, wildcard: false });
  app.log.info(`Админка: ${env.adminDist}`);
}
await app.register(adminRoutes, { prefix: '/api' });
await app.register(playerRoutes, { prefix: '/api/player' });

setupRealtime(app.server);
await app.listen({ port: env.port, host: '0.0.0.0' });
