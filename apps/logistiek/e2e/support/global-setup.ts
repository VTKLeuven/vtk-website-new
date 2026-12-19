import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { db, seedE2E } from './data';

/** Maakt de E2E-inventaris aan en onthoudt wanneer de run begon, voor het opruimen. */
export default async function globalSetup(): Promise<void> {
  const startedAt = new Date().toISOString();
  writeFileSync(path.join(__dirname, '.run-started'), startedAt);
  await seedE2E();
  await db().$disconnect();
}
