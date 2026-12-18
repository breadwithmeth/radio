import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export const dataDir = () => app.getPath('userData');
// Не 'cache': на macOS/Windows имя без учёта регистра совпадает с папкой Cache самого Chromium,
// и Electron при запуске её чистит — треки пропадали.
export const cacheDir = () => path.join(dataDir(), 'tracks');
export const cachePath = (hash: string) => path.join(cacheDir(), `${hash}.mp3`);

export function readJson<T>(name: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir(), name), 'utf8')) as T;
  } catch {
    return null;
  }
}

/** Атомарная запись: сначала во временный файл, затем rename — файл не побьётся при выключении питания */
export function writeJson(name: string, data: unknown) {
  const file = path.join(dataDir(), name);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
  fs.renameSync(`${file}.tmp`, file);
}

export interface Config {
  serverUrl: string;
  token: string;
}
