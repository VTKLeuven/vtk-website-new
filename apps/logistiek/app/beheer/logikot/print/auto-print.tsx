'use client';

import { useEffect } from 'react';

/**
 * Opent het afdrukvenster zodra het blad er staat, voor "Week afdrukken" en
 * "Dag afdrukken" in Logikot: één klik, niet eerst een voorbeeld en dan nog een
 * knop. Daarna haalt het `afdrukken=1` uit het adres, zodat herladen of terug
 * niet opnieuw de printer opent.
 */
export function AutoPrint() {
  useEffect(() => {
    let cancelled = false;
    const url = new URL(window.location.href);
    url.searchParams.delete('afdrukken');
    window.history.replaceState(window.history.state, '', url);
    void document.fonts.ready.then(() => {
      if (!cancelled) window.requestAnimationFrame(() => window.print());
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
