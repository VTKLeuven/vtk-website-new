'use client';

import { useState } from 'react';
import { CategoryThumb } from '@/components/category-thumb';
import type { CatalogPhoto } from '@/lib/catalog-entry';

/**
 * De foto's van een item in het detailvenster: de grote foto en, bij meer dan
 * één, de miniaturen eronder. Voor elke bron dezelfde (D15); een foto van de
 * provincie laadt zonder referrer, zoals op hun eigen kaart.
 */
export function ItemGallery({
  name,
  photos,
  categoryName,
}: {
  name: string;
  photos: CatalogPhoto[];
  categoryName?: string | null;
}) {
  const [active, setActive] = useState(0);
  if (!photos.length) return <div className="aspect-[16/9] w-full"><CategoryThumb categoryName={categoryName} /></div>;
  const shown = photos[Math.min(active, photos.length - 1)];
  return <div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={shown.src} alt={name} width={1200} height={675} decoding="async" referrerPolicy={shown.external ? 'no-referrer' : undefined} className="aspect-[16/9] w-full object-cover" />
    {photos.length > 1 ? <div className="flex gap-2 overflow-x-auto p-3">
      {photos.map((photo, index) => <button key={photo.src} type="button" onClick={() => setActive(index)} aria-label={`Toon foto ${index + 1}`} aria-pressed={active === index} className={`h-14 w-16 shrink-0 overflow-hidden rounded-md border-2 ${active === index ? 'border-vtk-yellow' : 'border-transparent'}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.thumbSrc} alt="" width={64} height={56} loading="lazy" decoding="async" referrerPolicy={photo.external ? 'no-referrer' : undefined} className="h-full w-full object-cover" />
      </button>)}
    </div> : null}
  </div>;
}
