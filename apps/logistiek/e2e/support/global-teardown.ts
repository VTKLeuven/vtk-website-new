import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { cleanupE2E, db } from './data';

/** Ruimt op wat deze run aanmaakte. `E2E_KEEP=1` laat alles staan om rond te kijken. */
export default async function globalTeardown(): Promise<void> {
  if (process.env.E2E_KEEP === '1') return;
  const marker = path.join(__dirname, '.run-started');
  const since = existsSync(marker) ? new Date(readFileSync(marker, 'utf8')) : new Date();
  await cleanupE2E(since);
  rmSync(marker, { force: true });
  await db().$disconnect();
}
