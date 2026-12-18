import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { PlayerCommand, PlayerStatus } from '@radio/core';
import { prisma } from './db.js';
import { env } from './env.js';

export interface LiveStatus extends PlayerStatus {
  online: boolean;
  updatedAt: string;
}

const live = new Map<string, LiveStatus>();
let io: Server;

export function getLiveStatuses() {
  return Object.fromEntries(live);
}

export function setupRealtime(server: HttpServer) {
  io = new Server(server, { cors: { origin: true } });

  // Плееры
  const players = io.of('/player');
  players.use(async (socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    const loc = token ? await prisma.location.findUnique({ where: { token } }) : null;
    if (!loc) return next(new Error('unauthorized'));
    socket.data.locationId = loc.id;
    next();
  });
  players.on('connection', (socket) => {
    const id: string = socket.data.locationId;
    socket.join(`loc:${id}`);
    touch(id);
    socket.on('status', (s: PlayerStatus) => {
      const st: LiveStatus = { ...s, online: true, updatedAt: new Date().toISOString() };
      live.set(id, st);
      io.of('/admin').emit('status', { locationId: id, status: st });
      touch(id);
    });
    socket.on('disconnect', async () => {
      const sockets = await players.in(`loc:${id}`).fetchSockets();
      if (sockets.length > 0) return;
      const prev = live.get(id);
      if (prev) {
        prev.online = false;
        prev.updatedAt = new Date().toISOString();
        io.of('/admin').emit('status', { locationId: id, status: prev });
      }
    });
  });

  // Админка — живые статусы точек
  const admin = io.of('/admin');
  admin.use((socket, next) => (socket.handshake.auth?.token === env.adminToken ? next() : next(new Error('unauthorized'))));
  admin.on('connection', (socket) => socket.emit('statuses', getLiveStatuses()));
}

const lastTouch = new Map<string, number>();
function touch(id: string) {
  const now = Date.now();
  if (now - (lastTouch.get(id) ?? 0) < 60_000) return;
  lastTouch.set(id, now);
  prisma.location.update({ where: { id }, data: { lastSeenAt: new Date() } }).catch(() => {});
}

export function sendCommand(locationId: string, cmd: PlayerCommand) {
  io.of('/player').to(`loc:${locationId}`).emit('command', cmd);
}

/** Сообщить плеерам, что манифест мог измениться — они перезапросят и сравнят версию */
export function notifyManifestChanged(locationIds?: string[]) {
  const ns = io.of('/player');
  if (!locationIds) ns.emit('manifest:changed');
  else locationIds.forEach((id) => ns.to(`loc:${id}`).emit('manifest:changed'));
}
