import "server-only";

import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { promisify } from "node:util";
import { deflate } from "node:zlib";

import { drawGroupPhoto, frontOf, lookKey, photoScale } from "./avatar/photo";
import { pngFile, pngRows } from "./avatar/png";
import type { AppStudyPhoto, AppStudyPhotoRequest } from "./contract";

/**
 * De groepsfoto van Samen blokken, getekend op de server (29 december 2026). De tekencode is die van de app
 * (`avatar/`, een kopie: `node scripts/sync-avatar.mjs`), dus wie geen verbinding heeft, tekent op het toestel
 * exact hetzelfde beeld.
 *
 * Bijgehouden in het geheugen, op wie er hoe op staat: iedereen in een groep vraagt dezelfde foto, en trekt
 * iemand iets anders aan, dan is het vanzelf een andere. Na een herstart is de eerste opnieuw tekenen een
 * paar honderd milliseconden, dus een tabel is het niet waard. Ook elke figuur apart blijft staan
 * (`frontOf`), zodat een nieuwe trui in een groep van tachtig maar één figuur kost.
 */
const MAX_PHOTOS = 200;
const photos = new Map<string, Promise<AppStudyPhoto>>();
const pack = promisify(deflate);

type Members = AppStudyPhotoRequest["members"];

export function studyPhoto(members: Members): Promise<AppStudyPhoto> {
  const key = createHash("sha256")
    .update(members.map(({ look, hand }) => `${lookKey(look)}>${hand ?? ""}`).join("\n"))
    .digest("base64");
  const known = photos.get(key);
  if (known) {
    // Opnieuw achteraan: wat het langst niet gevraagd is, gaat er het eerst uit.
    photos.delete(key);
    photos.set(key, known);
    return known;
  }
  const photo = draw(members);
  if (photos.size >= MAX_PHOTOS) photos.delete(photos.keys().next().value as string);
  photos.set(key, photo);
  // Een mislukte foto houden we niet bij.
  photo.catch(() => photos.delete(key));
  return photo;
}

async function draw(members: Members): Promise<AppStudyPhoto> {
  // Per figuur even ademen, zodat andere aanvragen niet op een hele groep wachten.
  for (const { look } of members) {
    frontOf(look);
    await setImmediate();
  }
  const { picture, people, ...photo } = drawGroupPhoto(
    members.map(({ look, hand }, index) => ({
      id: String(index),
      look,
      holdsHandWith: hand === undefined ? undefined : String(hand),
    })),
  );
  const scale = photoScale(members.length);
  const png = pngFile(picture.w * scale, picture.h * scale, 6, await pack(pngRows(picture, scale), { level: 9 }));
  return {
    ...photo,
    scale,
    uri: `data:image/png;base64,${Buffer.from(png).toString("base64")}`,
    people: people.map(({ id, ...box }) => ({ member: Number(id), ...box })),
  };
}
