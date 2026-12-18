import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Manifest } from '@radio/core';
import { cacheDir, cachePath, type Config } from './store';

/** Какие файлы уже лежат в кэше (по sha256) */
export const cached = new Set<string>();

export function scanCache() {
  fs.mkdirSync(cacheDir(), { recursive: true });
  for (const f of fs.readdirSync(cacheDir())) {
    if (f.endsWith('.part')) fs.rmSync(`${cacheDir()}/${f}`, { force: true });
    else if (/^[a-f0-9]{64}\.mp3$/.test(f)) cached.add(f.slice(0, 64));
  }
}

export async function fetchManifest(cfg: Config): Promise<Manifest> {
  const res = await fetch(`${cfg.serverUrl}/api/player/manifest`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401) throw new Error('Неверный токен точки');
  if (!res.ok) throw new Error(`Сервер ответил ${res.status}`);
  return (await res.json()) as Manifest;
}

/** Скачивает файл в кэш с проверкой sha256 */
export async function download(cfg: Config, url: string, hash: string) {
  if (cached.has(hash)) return;
  const part = `${cachePath(hash)}.${process.pid}.part`;
  const res = await fetch(`${cfg.serverUrl}${url}`, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok || !res.body) throw new Error(res.status === 404 ? 'файла нет на сервере' : `ошибка ${res.status}`);
  const h = createHash('sha256');
  const body = Readable.fromWeb(res.body as never);
  body.on('data', (c: Buffer) => h.update(c));
  await pipeline(body, fs.createWriteStream(part));
  if (h.digest('hex') !== hash) {
    await fsp.rm(part, { force: true });
    throw new Error(`Контрольная сумма не совпала: ${url}`);
  }
  await fsp.rename(part, cachePath(hash));
  cached.add(hash);
}

/** Скачивает все недостающие треки манифеста (по 2 параллельно). Возвращает, сколько не удалось скачать. */
export async function downloadAll(cfg: Config, m: Manifest, onProgress: () => void): Promise<{ failed: number; firstError: string }> {
  const queue = m.tracks.filter((t) => !cached.has(t.hash));
  let failed = 0;
  let firstError = '';
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        await download(cfg, t.url, t.hash);
        onProgress();
      } catch (e) {
        failed++;
        firstError ||= `«${t.title}»: ${(e as Error).message}`;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return { failed, firstError };
}

/** Удаляет из кэша файлы, которых больше нет в манифесте */
export async function cleanupCache(m: Manifest, keep: Set<string> = new Set()) {
  const needed = new Set(m.tracks.map((t) => t.hash));
  for (const hash of [...cached]) {
    if (needed.has(hash) || keep.has(hash)) continue;
    try {
      await fsp.rm(cachePath(hash), { force: true });
      cached.delete(hash);
    } catch {
      // файл ещё открыт (Windows) — удалим при следующей синхронизации
    }
  }
}
