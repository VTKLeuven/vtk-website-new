'use client';

import { useEffect } from 'react';

/**
 * Klapt de rij open waar het adres naar wijst (`/beheer/evenementen#<id>`).
 *
 * De browser scrolt er zelf naartoe, maar een dichte `<details>` blijft dicht:
 * wie vanuit een aanvraag kwam om het evenement te zien, stond dan voor een
 * regel in plaats van bij wat eraan hangt.
 */
export function OpenFromHash() {
  useEffect(() => {
    function open() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const details = id ? document.getElementById(id)?.querySelector('details') : null;
      if (details) details.open = true;
    }
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
  return null;
}
