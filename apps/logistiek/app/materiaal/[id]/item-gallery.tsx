'use client';

import { useState } from 'react';
import type { CatalogPhoto } from '@/lib/catalog-entry';
import { CUTOUT_GROUND, CUTOUT_PHOTO } from '../cutout-photo';

/**
 * De foto's van een item in het detailvenster: de grote foto en, bij meer dan
 * één, de miniaturen eronder. Voor elke bron dezelfde (D15); een foto van de
 * provincie laadt zonder referrer, zoals op hun eigen kaart. De foto staat er
 * volledig op: van een pinguïn of een staander wil je zien hoe hoog hij is.
 */
export function ItemGallery({
  name,
  photos,
  cutout,
  locale,
}: {
  name: string;
  photos: CatalogPhoto[];
  /** Een toestel op wit, uit de catalogus van de provincie. */
  cutout: boolean;
  locale: 'nl' | 'en';
}) {
  const [active, setActive] = useState(0);
  if (!photos.length) return null;
  const shown = photos[Math.min(active, photos.length - 1)];
  return (
    <div>
      <div className={cutout ? CUTOUT_GROUND : 'bg-vtk-paper-2'}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={shown.src}
          alt={name}
          width={1200}
          height={675}
          decoding="async"
          referrerPolicy={shown.external ? 'no-referrer' : undefined}
          className={`block aspect-[4/3] max-h-[420px] ${cutout ? `${CUTOUT_PHOTO} p-6` : 'w-full object-contain'}`}
        />
      </div>
      {photos.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto px-5 pt-4 pb-1">
          {photos.map((photo, index) => (
            <button
              key={photo.src}
              type="button"
              onClick={() => setActive(index)}
              aria-label={locale === 'en' ? `Show photo ${index + 1}` : `Toon foto ${index + 1}`}
              aria-pressed={active === index}
              className={`h-14 w-16 shrink-0 overflow-hidden rounded-[10px] border-2 focus-visible:-outline-offset-2 ${
                active === index ? 'border-vtk-navy' : 'border-vtk-navy/10 hover:border-vtk-navy/40'
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.thumbSrc}
                alt=""
                width={64}
                height={56}
                loading="lazy"
                decoding="async"
                referrerPolicy={photo.external ? 'no-referrer' : undefined}
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
