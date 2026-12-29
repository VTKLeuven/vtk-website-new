import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STUDY_LOOK_DEFAULT, STUDY_PHOTO_MAX, type AppStudyLook } from '@/lib/app-api/contract';
import { appStudyPhotoSchema } from '@/lib/app-api/schemas';
import { studyPhoto } from '@/lib/app-api/studyPhoto';

const look = (over: Partial<AppStudyLook> = {}): AppStudyLook => ({ ...STUDY_LOOK_DEFAULT, extras: [], ...over });
const crowd = (count: number) => Array.from({ length: count }, (_, i) => ({ look: look({ skin: i % 10, height: i % 4, build: Math.floor(i / 4) % 4 }) }));

describe('de groepsfoto van Samen blokken', () => {
  it('zet iedereen er een keer op, met een PNG op de juiste schaal', async () => {
    const photo = await studyPhoto(crowd(5));
    expect(photo.people.map((person) => person.member).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(photo.wide).toBe(false);
    const png = Buffer.from(photo.uri.replace('data:image/png;base64,', ''), 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(photo.w * photo.scale);
    expect(png.readUInt32BE(20)).toBe(photo.h * photo.scale);
  });

  it('geeft dezelfde foto uit de cache, en een nieuwe zodra iemand iets anders draagt', async () => {
    const members = crowd(4);
    const first = await studyPhoto(members);
    expect(await studyPhoto(structuredClone(members))).toBe(first);
    const other = await studyPhoto([{ look: look({ skin: 9, freckles: 2 }) }, ...members.slice(1)]);
    expect(other).not.toBe(first);
  });

  it('laat een koppel elkaars hand vasthouden, en een grote groep een panorama zijn', async () => {
    const [a, b, ...rest] = crowd(20);
    const photo = await studyPhoto([{ ...a, hand: 1 }, { ...b, hand: 0 }, ...rest]);
    expect(photo.hands).toHaveLength(1);
    expect(photo.wide).toBe(true);
  });

  it('aanvaardt enkel echte figuren, en niet te veel', () => {
    expect(appStudyPhotoSchema.safeParse({ members: crowd(STUDY_PHOTO_MAX) }).success).toBe(true);
    expect(appStudyPhotoSchema.safeParse({ members: crowd(STUDY_PHOTO_MAX + 1) }).success).toBe(false);
    expect(appStudyPhotoSchema.safeParse({ members: [] }).success).toBe(false);
    expect(appStudyPhotoSchema.safeParse({ members: [{ look: { ...look(), top: 'bestaat-niet' } }] }).success).toBe(false);
  });

  // Zoals bij het contract: enkel wanneer vtk-app ernaast staat, dus niet in CI.
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const app = resolve(process.env.VTK_APP_DIR ?? join(root, '..', 'vtk-app'));
  it.skipIf(!existsSync(join(app, 'src/avatar/photo.ts')))('tekent met dezelfde code als vtk-app', () => {
    const run = spawnSync(process.execPath, [join(root, 'scripts/sync-avatar.mjs'), '--check'], { env: { ...process.env, VTK_APP_DIR: app }, encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });
});
