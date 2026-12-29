/**
 * De zijbalk van logistiek.vtk.be/beheer, voor Meer › Beheer Logistiek in de app.
 *
 * apps/web kan apps/logistiek niet importeren, dus de lijst staat hier een tweede
 * keer. `test/appLogisticsNav.test.ts` leest `apps/logistiek/app/beheer/beheer-nav.tsx`
 * en faalt zodra een onderdeel, adres of naam niet meer gelijkloopt. Het
 * overzicht (`/beheer`) staat er niet in: dat is het scherm in de app zelf.
 */
import type { Permission } from "@vtk/auth";

export type LogisticsNavLink = { key: string; href: string; nl: string; en: string };

export type LogisticsNavGroup = {
  key: string;
  /** `null`: losse onderdelen, zonder kop. */
  label: { nl: string; en: string } | null;
  /** Extra recht bovenop `logistiek.manage`; leeg = elk teamlid. */
  permission?: Permission;
  links: LogisticsNavLink[];
};

export const LOGISTICS_NAV: LogisticsNavGroup[] = [
  {
    key: "daily",
    label: null,
    links: [
      { key: "logikot", href: "/beheer/logikot", nl: "Logikot", en: "Logikot" },
      { key: "events", href: "/beheer/evenementen", nl: "Evenementen", en: "Events" },
    ],
  },
  {
    key: "material",
    label: { nl: "Materiaal", en: "Material" },
    links: [
      { key: "requests", href: "/beheer/aanvragen", nl: "Aanvragen", en: "Requests" },
      { key: "inventory", href: "/beheer/materiaal", nl: "Inventaris", en: "Inventory" },
    ],
  },
  {
    key: "rides",
    label: null,
    links: [{ key: "trips", href: "/beheer/vervoer", nl: "Ritaanvragen", en: "Ride requests" }],
  },
  {
    key: "drinks",
    label: { nl: "Flesserke", en: "Flesserke" },
    links: [
      { key: "drinksStock", href: "/beheer/flesserke", nl: "Voorraad", en: "Stock" },
      { key: "drinksRequests", href: "/beheer/flesserke/aanvragen", nl: "Aanvragen", en: "Requests" },
    ],
  },
  {
    // Het Theokot beheert zijn eigen materiaal, met een eigen recht: deze groep
    // staat er enkel voor wie dat heeft (`logisticsSections`).
    key: "theokot",
    label: { nl: "Theokot", en: "Theokot" },
    permission: "logistiek.theokot",
    links: [
      { key: "theokotRequests", href: "/beheer/theokot/aanvragen", nl: "Aanvragen", en: "Requests" },
      { key: "theokotInventory", href: "/beheer/theokot/inventaris", nl: "Inventaris", en: "Inventory" },
    ],
  },
  {
    key: "planning",
    label: null,
    links: [
      { key: "calendar", href: "/beheer/kalender", nl: "Kalender", en: "Calendar" },
      { key: "transportplanning", href: "/beheer/vervoer/week", nl: "Transportplanning", en: "Transport planning" },
    ],
  },
  {
    key: "other",
    label: { nl: "Overig", en: "Other" },
    links: [
      { key: "templates", href: "/beheer/sjablonen", nl: "Sjablonen", en: "Templates" },
      { key: "drivers", href: "/beheer/chauffeurs", nl: "Chauffeurs", en: "Drivers" },
      { key: "stats", href: "/beheer/statistieken", nl: "Statistieken", en: "Statistics" },
      { key: "collectengo", href: "/beheer/collectengo", nl: "Collect&Go", en: "Collect&Go" },
      { key: "provincie", href: "/beheer/provincie", nl: "Provincie", en: "Province" },
      { key: "texts", href: "/beheer/teksten", nl: "Teksten", en: "Texts" },
      { key: "settings", href: "/beheer/instellingen", nl: "Instellingen", en: "Settings" },
    ],
  },
];
