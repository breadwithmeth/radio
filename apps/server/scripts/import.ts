/**
 * Массовый импорт сгенерированной музыки из папки:
 *   pnpm --filter @radio/server import <папка> [--kind MUSIC|AD|JINGLE] [--playlist "Название"]
 * Треки нормализуются, дубликаты пропускаются; с --playlist добавляются в конец плейлиста (создаётся, если нет).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ingestAudio } from '../src/audio.js';
import { prisma } from '../src/db.js';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { kind: { type: 'string', default: 'MUSIC' }, playlist: { type: 'string' }, artist: { type: 'string' } },
});
const dir = positionals[0];
if (!dir) {
  console.error('Укажите папку с аудиофайлами');
  process.exit(1);
}
const kind = values.kind as 'MUSIC' | 'AD' | 'JINGLE';
const exts = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.opus']);

async function walk(d: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (exts.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out.sort();
}

const files = await walk(path.resolve(dir));
console.log(`Найдено файлов: ${files.length}`);
const ids: string[] = [];
for (const [i, f] of files.entries()) {
  try {
    const t = await ingestAudio(f, { title: path.basename(f, path.extname(f)), artist: values.artist ?? null, kind });
    ids.push(t.id);
    console.log(`[${i + 1}/${files.length}] ${t.title} (${Math.round(t.durationMs / 1000)} с)`);
  } catch (e) {
    console.error(`[${i + 1}/${files.length}] ошибка ${f}:`, (e as Error).message);
  }
}

if (values.playlist && ids.length) {
  const pl =
    (await prisma.playlist.findFirst({ where: { name: values.playlist } })) ??
    (await prisma.playlist.create({ data: { name: values.playlist } }));
  const count = await prisma.playlistItem.count({ where: { playlistId: pl.id } });
  const r = await prisma.playlistItem.createMany({
    data: ids.map((trackId, i) => ({ playlistId: pl.id, trackId, position: count + i })),
    skipDuplicates: true,
  });
  console.log(`В плейлист «${pl.name}» добавлено: ${r.count}`);
}
await prisma.$disconnect();
