import path from 'node:path';

const required = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`Не задана переменная окружения ${name}`);
  return v;
};

export const env = {
  port: Number(process.env.PORT ?? 4000),
  adminToken: required('ADMIN_TOKEN'),
  storageDir: path.resolve(process.env.STORAGE_DIR ?? './storage'),
  musicLufs: Number(process.env.MUSIC_LUFS ?? -16),
  adLufs: Number(process.env.AD_LUFS ?? -15),
  /** Собранная админка (apps/admin/dist) — раздаётся с того же домена, если папка есть */
  adminDist: path.resolve(process.env.ADMIN_DIST ?? '../admin/dist'),
};
