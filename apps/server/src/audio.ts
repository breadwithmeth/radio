import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { TrackKind } from '@prisma/client';
import { prisma } from './db.js';
import { env } from './env.js';

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exit ${code}: ${err.slice(-500)}`))));
  });
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}

export const filePath = (hash: string) => path.join(env.storageDir, `${hash}.mp3`);

/**
 * Нормализует громкость (EBU R128 loudnorm), перекодирует в MP3 192k
 * и сохраняет трек. Одинаковые файлы не дублируются (по sha256).
 */
export async function ingestAudio(srcFile: string, meta: { title: string; artist?: string | null; kind: TrackKind }) {
  await fs.mkdir(env.storageDir, { recursive: true });
  const tmp = path.join(env.storageDir, `.tmp-${randomUUID()}.mp3`);
  const lufs = meta.kind === 'MUSIC' ? env.musicLufs : env.adLufs;
  try {
    await run('ffmpeg', [
      '-hide_banner', '-y', '-i', srcFile, '-vn',
      '-af', `loudnorm=I=${lufs}:TP=-1.5:LRA=11`,
      '-ar', '44100', '-ac', '2', '-codec:a', 'libmp3lame', '-b:a', '192k',
      '-map_metadata', '-1', tmp,
    ]);
    const probe = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', tmp]);
    const durationMs = Math.round(parseFloat(probe.trim()) * 1000);
    const hash = await sha256(tmp);
    const existing = await prisma.track.findUnique({ where: { hash } });
    if (existing) {
      await fs.rm(tmp, { force: true });
      return existing;
    }
    const { size } = await fs.stat(tmp);
    await fs.rename(tmp, filePath(hash));
    return prisma.track.create({
      data: { title: meta.title, artist: meta.artist ?? null, kind: meta.kind, hash, sizeBytes: size, durationMs },
    });
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
