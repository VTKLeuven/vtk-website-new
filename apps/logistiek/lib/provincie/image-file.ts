import 'server-only';

import sharp from 'sharp';

/**
 * Wat er van een foto van de provincie in onze bucket komt, zoals bij een
 * upload van ons (`lib/upload.ts`): de bytes beslissen, niet de header. Sharp
 * moet ze kunnen lezen, en dan wordt het een nieuwe JPEG van hoogstens 1200 px.
 * Dat haalt EXIF en elke ingebedde payload weg, en de mediaroute serveert ze
 * dan als gewone `image/jpeg`.
 *
 * Een productfoto met een doorzichtige achtergrond (PNG) krijgt wit: een JPEG
 * kent geen transparantie, en sharp zou er anders zwart van maken.
 *
 * Geen thumbnail ernaast: hun foto's zijn 500 px (december 2026), een
 * thumbnail van 400 px scheelt daar bijna niets.
 */
export async function provincieImageToJpeg(
  bytes: Buffer
): Promise<{ body: Buffer; width: number | null; height: number | null }> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { body: data, width: info.width ?? null, height: info.height ?? null };
}
