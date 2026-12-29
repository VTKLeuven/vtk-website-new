'use client';

import { AdminNav, type AdminNavNode } from '@vtk/ui';
import { LogisticsIcon } from '@/components/logistics-icon';
import { ADMIN_NAV_COLLAPSED_COOKIE } from '@/lib/admin-nav-cookie';

/** Wat het Theokot beheert; staat enkel in de zijbalk van wie `logistiek.theokot` heeft. */
const theokotNode: AdminNavNode = {
  type: 'group',
  key: 'theokot',
  label: 'Theokot',
  items: [
    { key: 'theokotRequests', href: '/beheer/theokot/aanvragen', label: 'Aanvragen' },
    { key: 'theokotInventory', href: '/beheer/theokot/inventaris', label: 'Inventaris' },
  ],
};

const nodes: AdminNavNode[] = [
  {
    type: 'item',
    item: { key: 'overview', href: '/beheer', label: 'Overzicht', exact: true },
  },
  {
    // De week van de loods (M28): wat er per dag en per evenement mee moet,
    // afdrukken en aantikken. Werk van elke dag, dus vooraan.
    type: 'item',
    item: { key: 'logikot', href: '/beheer/logikot', label: 'Logikot' },
  },
  {
    type: 'item',
    item: { key: 'events', href: '/beheer/evenementen', label: 'Evenementen' },
  },
  {
    // Zoals Flesserke (M26): wie het vraagt en wat er is, onder één kop. De
    // adressen blijven wat ze waren; enkel de zijbalk groepeert ze.
    type: 'group',
    key: 'material',
    label: 'Materiaal',
    items: [
      { key: 'requests', href: '/beheer/aanvragen', label: 'Aanvragen' },
      { key: 'inventory', href: '/beheer/materiaal', label: 'Inventaris' },
    ],
  },
  {
    // exact: /beheer/vervoer/week (Transportplanning) heeft zijn eigen
    // hoofdnavigatie-item; zonder exact zou dat subpad ook "Ritaanvragen" als
    // actief markeren, wat de twee juist verwarrend naast elkaar zet.
    type: 'item',
    item: { key: 'trips', href: '/beheer/vervoer', label: 'Ritaanvragen', exact: true },
  },
  {
    // Twee lijsten sinds M4: wat er in de kast staat, en wie er wat van vraagt.
    // `exact` op Voorraad, anders licht die ook op bij de aanvragen eronder.
    type: 'group',
    key: 'drinks',
    label: 'Flesserke',
    items: [
      { key: 'drinksStock', href: '/beheer/flesserke', label: 'Voorraad', exact: true },
      { key: 'drinksRequests', href: '/beheer/flesserke/aanvragen', label: 'Aanvragen' },
    ],
  },
  {
    type: 'item',
    item: { key: 'calendar', href: '/beheer/kalender', label: 'Kalender' },
  },
  {
    type: 'item',
    item: { key: 'transportplanning', href: '/beheer/vervoer/week', label: 'Transportplanning' },
  },
  {
    type: 'group',
    key: 'other',
    label: 'Overig',
    items: [
      { key: 'templates', href: '/beheer/sjablonen', label: 'Sjablonen' },
      { key: 'drivers', href: '/beheer/chauffeurs', label: 'Chauffeurs' },
      { key: 'stats', href: '/beheer/statistieken', label: 'Statistieken' },
      // Collect&Go stond onder "Uitleen" en verhuist mee naar Overig: het is
      // net als Sjablonen en Instellingen een incidenteel beheerschermpje
      // (de binnengekomen bestellingen nakijken, geen dagelijkse werklijst),
      // niet iets dat op het hoofdniveau naast Ritten en Flesserke moet staan.
      { key: 'collectengo', href: '/beheer/collectengo', label: 'Collect&Go' },
      // De catalogus van de provinciale uitleendienst (M24): naast Collect&Go,
      // want het is net zo een koppeling met een systeem dat niet van ons is.
      { key: 'provincie', href: '/beheer/provincie', label: 'Provincie' },
      { key: 'texts', href: '/beheer/teksten', label: 'Teksten' },
      { key: 'settings', href: '/beheer/instellingen', label: 'Instellingen' },
    ],
  },
];

// Een icoon per onderdeel, en niet vier keer de kalender: Overzicht,
// Evenementen, Aanvragen, Chauffeurs en Kalender droegen alle vijf hetzelfde
// blaadje, waardoor de zijbalk enkel nog op het woord te lezen was.
//
// Tweede ronde, om dezelfde reden. Sjablonen, Teksten en Instellingen droegen
// alle drie het potlood van de groep "Overig" waarin ze staan, en Ritaanvragen,
// Transportplanning en Collect&Go alle drie dezelfde bestelwagen. Een icoon dat
// naast zijn buur hetzelfde is, is geen icoon meer maar een opvulling.
const icons = {
  overview: <LogisticsIcon name="dashboard" className="h-4 w-4 shrink-0" />,
  material: <LogisticsIcon name="material" className="h-4 w-4 shrink-0" />,
  logikot: <LogisticsIcon name="check" className="h-4 w-4 shrink-0" />,
  requests: <LogisticsIcon name="request" className="h-4 w-4 shrink-0" />,
  events: <LogisticsIcon name="event" className="h-4 w-4 shrink-0" />,
  inventory: <LogisticsIcon name="material" className="h-4 w-4 shrink-0" />,
  templates: <LogisticsIcon name="template" className="h-4 w-4 shrink-0" />,
  drinks: <LogisticsIcon name="bottle" className="h-4 w-4 shrink-0" />,
  drinksStock: <LogisticsIcon name="bottle" className="h-4 w-4 shrink-0" />,
  drinksRequests: <LogisticsIcon name="request" className="h-4 w-4 shrink-0" />,
  theokot: <LogisticsIcon name="cup" className="h-4 w-4 shrink-0" />,
  theokotRequests: <LogisticsIcon name="request" className="h-4 w-4 shrink-0" />,
  theokotInventory: <LogisticsIcon name="cup" className="h-4 w-4 shrink-0" />,
  collectengo: <LogisticsIcon name="basket" className="h-4 w-4 shrink-0" />,
  provincie: <LogisticsIcon name="building" className="h-4 w-4 shrink-0" />,
  trips: <LogisticsIcon name="van" className="h-4 w-4 shrink-0" />,
  transportplanning: <LogisticsIcon name="planning" className="h-4 w-4 shrink-0" />,
  drivers: <LogisticsIcon name="driver" className="h-4 w-4 shrink-0" />,
  stats: <LogisticsIcon name="chart" className="h-4 w-4 shrink-0" />,
  other: <LogisticsIcon name="edit" className="h-4 w-4 shrink-0" />,
  calendar: <LogisticsIcon name="reservation" className="h-4 w-4 shrink-0" />,
  texts: <LogisticsIcon name="text" className="h-4 w-4 shrink-0" />,
  settings: <LogisticsIcon name="settings" className="h-4 w-4 shrink-0" />,
};

/** Onthoudt de keuze voor de volgende pagina; zie `lib/admin-nav-cookie.ts`. */
function rememberCollapsed(collapsed: boolean) {
  document.cookie = collapsed
    ? `${ADMIN_NAV_COLLAPSED_COOKIE}=1; path=/; max-age=31536000; samesite=lax`
    : `${ADMIN_NAV_COLLAPSED_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/**
 * Inklappen loopt via `AdminNav`, net als in de admin van vtk.be: één knop naast
 * de titel, en ingeklapt een rail met de iconen. Logistiek had eerst een eigen
 * versie, met drie knoppen voor hetzelfde en een zwevende knop die over de uren
 * van de planning schoof (zie `docs/design-decisions.md`).
 */
/** Theokot komt na Flesserke: de drie soorten materiaal staan zo bij elkaar. */
function visibleNodes(logistiek: boolean, theokot: boolean): AdminNavNode[] {
  if (!logistiek) return theokot ? [theokotNode] : [];
  if (!theokot) return nodes;
  const after = nodes.findIndex((node) => node.type === 'group' && node.key === 'drinks') + 1;
  return [...nodes.slice(0, after), theokotNode, ...nodes.slice(after)];
}

export function BeheerNav({
  logistiek,
  theokot,
  collapsed,
  collapseLabels,
}: {
  logistiek: boolean;
  theokot: boolean;
  collapsed: boolean;
  collapseLabels: { collapse: string; expand: string; shortcut: string };
}) {
  return (
    <AdminNav
      title="Beheer"
      nodes={visibleNodes(logistiek, theokot)}
      icons={icons}
      collapse={{ initial: collapsed, onChange: rememberCollapsed, labels: collapseLabels }}
    />
  );
}
