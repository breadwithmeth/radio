import fs from 'node:fs';
import path from 'node:path';
import type { PlayLogEntry } from '@radio/core';
import { dataDir, type Config } from './store';

/**
 * Очередь логов воспроизведения на диске. Пока нет связи — копится,
 * при восстановлении отправляется пачками. Сервер игнорирует повторы по id.
 */
const queueFile = () => path.join(dataDir(), 'logs.jsonl');
const sendingFile = () => path.join(dataDir(), 'logs.sending.jsonl');

export function appendLog(entry: PlayLogEntry) {
  fs.appendFileSync(queueFile(), JSON.stringify(entry) + '\n');
}

let flushing = false;
export async function flushLogs(cfg: Config) {
  if (flushing) return;
  flushing = true;
  try {
    if (!fs.existsSync(sendingFile())) {
      if (!fs.existsSync(queueFile())) return;
      fs.renameSync(queueFile(), sendingFile());
    }
    const entries = fs
      .readFileSync(sendingFile(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as PlayLogEntry];
        } catch {
          return [];
        }
      });
    for (let i = 0; i < entries.length; i += 1000) {
      const res = await fetch(`${cfg.serverUrl}/api/player/logs`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ logs: entries.slice(i, i + 1000) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`logs: ${res.status}`);
    }
    fs.rmSync(sendingFile(), { force: true });
  } catch {
    // нет связи — попробуем позже, файл остаётся
  } finally {
    flushing = false;
  }
}
