import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'material'
  | 'van'
  | 'car'
  | 'cargobike'
  | 'reservation'
  | 'dashboard'
  | 'event'
  | 'request'
  | 'driver'
  | 'check'
  | 'edit'
  | 'close'
  | 'hide'
  | 'show'
  | 'external'
  | 'expand'
  | 'collapse'
  | 'chevron'
  | 'template'
  | 'text'
  | 'settings'
  | 'planning'
  | 'basket'
  | 'bottle'
  // Het Theokot (beheer en de bron in de catalogus).
  | 'cup'
  | 'trash'
  | 'chart'
  | 'clock'
  | 'phone'
  | 'mail'
  | 'note'
  | 'people'
  | 'alert'
  | 'warning'
  | 'search'
  | 'moon'
  | 'building'
  | 'link'
  | 'unlink'
  // Logikot (M28): het blad afdrukken, en de lijst om aan te tikken.
  | 'print'
  | 'checklist'
  // De kit (components/kit): stappen, velden en rij-acties.
  | 'plus'
  | 'minus'
  | 'back'
  | 'forward'
  | 'pin'
  | 'person'
  | 'euro'
  // 'scan' is ook het overschot van een Collect&Go-bestelling scannen (M31).
  | 'scan'
  | 'download'
  | 'upload'
  | 'copy'
  | 'undo'
  | 'image'
  | 'box'
  | 'swap'
  | 'hash'
  | 'star'
  | 'dots';

export function LogisticsIcon({ name, className, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  const paths = {
    material: (
      <>
        <path d="M4 8.5 12 4l8 4.5v8L12 21l-8-4.5v-8Z" />
        <path d="m4.5 8.75 7.5 4.25 7.5-4.25M12 13v8" />
      </>
    ),
    cup: (
      <>
        <path d="M5 9h11.5v7a3.5 3.5 0 0 1-3.5 3.5H8.5A3.5 3.5 0 0 1 5 16V9Z" />
        <path d="M16.5 10.5h1.3a2.7 2.7 0 0 1 0 5.4h-1.3M8.5 3.5v2.3M12.7 3.5v2.3" />
      </>
    ),
    van: (
      <>
        <path d="M3 7.5h11v9H3zM14 10h3.4L21 13.6v2.9h-7z" />
        <path d="M6.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM17.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z" />
      </>
    ),
    // Een auto in zijaanzicht (F6.8): dak, ruiten, haakse wielkasten. De vorige
    // was een bak met twee wielen en las niet als auto. Nagekeken op 12px, de
    // grootte in een ritblok.
    car: (
      <>
        <path d="M5 17H3.5a.5.5 0 0 1-.5-.5V13a1 1 0 0 1 .7-1l2.2-.7L8 8.5A1.5 1.5 0 0 1 9.1 8h5.3a1.5 1.5 0 0 1 1.1.5l2.4 2.9 1.9.5a1 1 0 0 1 .7 1v3.1a.5.5 0 0 1-.5.5H19" />
        <path d="M9 17h6" />
        <circle cx="7" cy="17" r="2" />
        <circle cx="17" cy="17" r="2" />
        <path d="M12 8.2v3.2M5.9 11.4h11.2" />
      </>
    ),
    // Een bakfiets (F6.8): de bak vooraan op een klein wiel, een frame naar een
    // groot achterwiel, zadel en stuur. De vorige was een fiets zonder bak.
    cargobike: (
      <>
        <rect x="2" y="9" width="8.5" height="5" rx="1.2" />
        <circle cx="5" cy="18" r="2.2" />
        <circle cx="19" cy="16.5" r="3" />
        <path d="M5 15.8V14M10.5 12.5h3.5l5 4M14 12.5l1.4-4.6h2.4M10.5 10.5l1-4.2h2.2" />
      </>
    ),
    reservation: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M8 2.5v3M16 2.5v3M5 9h14M8.5 13h2M13.5 13h2M8.5 17h2" />
      </>
    ),
    // Overzicht, Evenementen en Aanvragen deelden tot nu het kalendericoon met
    // Kalender. Vier identieke iconen naast elkaar in de zijbalk maken het
    // icoon betekenisloos: je leest dan enkel nog het woord ernaast.
    dashboard: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    event: (
      <>
        <path d="M5.5 21.5V3" />
        <path d="M5.5 4h11.5l-2.3 3.6L17 11.2H5.5" />
      </>
    ),
    request: (
      <>
        <path d="M9.5 4.5H8A1.5 1.5 0 0 0 6.5 6v13.5A1.5 1.5 0 0 0 8 21h8a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 16 4.5h-1.5" />
        <rect x="9.5" y="2.5" width="5" height="4" rx="1.2" />
        <path d="M9.5 11.5h5M9.5 15.5h3" />
      </>
    ),
    driver: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <circle cx="12" cy="12" r="2.6" />
        <path d="M4 10h16M12 14.6v6.9" />
      </>
    ),
    check: <path d="m5 12 4.25 4.25L19 6.5" />,
    edit: (
      <>
        <path d="m14.7 5.3 4 4" />
        <path d="M4 20h4l10.7-10.7a2.83 2.83 0 0 0-4-4L4 16v4Z" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    hide: (
      <>
        <path d="M3 3l18 18" />
        <path d="M10.6 10.7a2 2 0 0 0 2.7 2.7" />
        <path d="M9.9 4.2A10.8 10.8 0 0 1 12 4c5.5 0 9 5.5 9 5.5a15.7 15.7 0 0 1-2.1 2.8M6.6 6.6C4.4 8 3 10.2 3 10.2s3.5 5.5 9 5.5c1.1 0 2.1-.2 3-.5" />
      </>
    ),
    show: (
      <>
        <path d="M3 12s3.5-5.5 9-5.5 9 5.5 9 5.5-3.5 5.5-9 5.5S3 12 3 12Z" />
        <circle cx="12" cy="12" r="2.5" />
      </>
    ),
    chevron: <path d="m7 10 5 5 5-5" />,
    // Vier hoeken die naar buiten wijzen: volledig scherm openen.
    expand: (
      <>
        <path d="M9 4H4v5" />
        <path d="M4 4l6 6" />
        <path d="M15 20h5v-5" />
        <path d="M20 20l-6-6" />
      </>
    ),
    // Dezelfde vier hoeken, naar binnen: volledig scherm sluiten.
    collapse: (
      <>
        <path d="M4 9h5V4" />
        <path d="M3 3l6 6" />
        <path d="M20 15h-5v5" />
        <path d="M21 21l-6-6" />
      </>
    ),
    external: (
      <>
        <path d="M14 4h6v6" />
        <path d="M20 4 11 13" />
        <path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
      </>
    ),
    /** Sjablonen: twee blaadjes over elkaar, want een sjabloon maak je na. */
    template: (
      <>
        <path d="M9 4h7l3 3v9a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
        <path d="M16 4v3.5H19" />
        <path d="M15.5 17v2a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h2" />
      </>
    ),
    /** Teksten: regels tekst, zoals in een alinea. */
    text: (
      <>
        <path d="M4.5 6h15" />
        <path d="M4.5 10.5h15" />
        <path d="M4.5 15h11" />
        <path d="M4.5 19.5h7" />
      </>
    ),
    /** Instellingen: schuifregelaars. Bij 16 pixels leest een tandwiel als vlek. */
    settings: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
        <path d="M9 7v0M15 12v0M7.5 17v0" />
        <circle cx="9" cy="7" r="2" />
        <circle cx="15" cy="12" r="2" />
        <circle cx="7.5" cy="17" r="2" />
      </>
    ),
    /** Weekplanning: een week als raster, het beeld van de planning zelf. */
    planning: (
      <>
        <rect x="3.5" y="5" width="17" height="15" rx="2" />
        <path d="M3.5 9.5h17" />
        <path d="M9 9.5V20M15 9.5V20" />
        <path d="M8 3.5v3M16 3.5v3" />
      </>
    ),
    /** Collect&Go: een winkelmandje; het is een bestelling en geen rit. */
    basket: (
      <>
        <path d="M4 9.5h16l-1.4 8.1a2 2 0 0 1-2 1.65H7.4a2 2 0 0 1-2-1.65Z" />
        <path d="m8.5 9.5 2.2-5M15.5 9.5l-2.2-5" />
        <path d="M10 13v3M14 13v3" />
      </>
    ),
    /**
     * Verwijderen: een vuilbak. Bewust niet het kruisje van `close`, want dat
     * betekent hier al "dit paneel toedoen"; twee betekenissen op één vorm is
     * precies de knop waar iemand per ongeluk op drukt.
     */
    trash: (
      <>
        <path d="M4.5 7h15" />
        <path d="M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7" />
        <path d="M6.5 7l.8 11.1A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.9L17.5 7" />
        <path d="M10.5 11v5M13.5 11v5" />
      </>
    ),
    /** Flesserke: een fles. Stond op hetzelfde doosje als de inventaris. */
    chart: (
      <>
        <path d="M4 20h16" />
        <path d="M7 20v-6M12 20V6M17 20v-9" />
      </>
    ),
    bottle: (
      <>
        <path d="M10 3h4v3.2c0 .6.2 1.1.6 1.6l1.2 1.4c.4.5.7 1.1.7 1.8v8a2 2 0 0 1-2 2H9.5a2 2 0 0 1-2-2v-8c0-.7.2-1.3.7-1.8l1.2-1.4c.4-.5.6-1 .6-1.6Z" />
        <path d="M7.5 13.5h9" />
      </>
    ),
    // De iconen van "Mijn ritten": uur, bellen, mailen, nota's, bijrijders,
    // een nota van Logistiek en zoeken.
    clock: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </>
    ),
    phone: (
      <path d="M5 4h3.5l1.5 4-2 1.3a10 10 0 0 0 6.7 6.7l1.3-2 4 1.5V19a1.5 1.5 0 0 1-1.5 1.5A15.5 15.5 0 0 1 3.5 5.5 1.5 1.5 0 0 1 5 4Z" />
    ),
    mail: (
      <>
        <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
        <path d="m4 7 8 6 8-6" />
      </>
    ),
    note: <path d="M4 5h16v11H9l-5 4V5Z" />,
    people: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2" />
      </>
    ),
    // Een kaal uitroepteken, voor in een rondje of een tegel. Los in een regel valt
    // het weg; daar staat `warning`, de driehoek.
    alert: <path d="M12 5v9M12 18.5h.01" />,
    warning: <path d="M12 4 2.8 19.6h18.4zM12 10v4.4M12 17h.01" />,
    search: (
      <>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    // De nacht in de transportplanning: in- en uitklappen van 00:00 tot 06:00.
    moon: <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" />,
    // De provinciale uitleendienst (M24): een gebouw met een fronton, de
    // overheid, en niet nog een doos zoals ons eigen materiaal.
    building: (
      <>
        <path d="M3.5 9 12 4.5 20.5 9" />
        <path d="M4.5 20h15M6.5 11v6.5M10 11v6.5M14 11v6.5M17.5 11v6.5" />
      </>
    ),
    // Koppelen aan ons item, en die koppeling weer losmaken.
    link: (
      <>
        <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
        <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
      </>
    ),
    unlink: (
      <>
        <path d="M13 6.34l1-1a4 4 0 0 1 5.66 5.66l-1.5 1.5" />
        <path d="M11 17.66l-1 1a4 4 0 0 1-5.66-5.66l1.5-1.5" />
        <path d="M4 4l16 16" />
      </>
    ),
    print: (
      <>
        <path d="M7 9V4h10v5" />
        <path d="M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2" />
        <path d="M7 14h10v6H7z" />
      </>
    ),
    checklist: (
      <>
        <path d="m4 6.5 1.5 1.5L8.5 5M4 12.5 5.5 14l3-3M4 18.5 5.5 20l3-3" />
        <path d="M11.5 7h8.5M11.5 13h8.5M11.5 19h8.5" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    minus: <path d="M5 12h14" />,
    back: <path d="M19 12H5M11 6l-6 6 6 6" />,
    forward: <path d="M5 12h14M13 6l6 6-6 6" />,
    pin: (
      <>
        <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z" />
        <circle cx="12" cy="10" r="2.4" />
      </>
    ),
    person: (
      <>
        <circle cx="12" cy="8" r="3.6" />
        <path d="M5 20c.6-3.8 3.4-5.8 7-5.8s6.4 2 7 5.8" />
      </>
    ),
    euro: <path d="M18 6.5A7 7 0 1 0 18 17.5M4 10.3h9M4 13.7h9" />,
    scan: (
      <>
        <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
        <path d="M8 8.5v7M11 8.5v7M13.5 8.5v7M16 8.5v7" />
      </>
    ),
    download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />,
    upload: <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14" />,
    copy: (
      <>
        <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
        <path d="M15.5 8.5v-2a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
      </>
    ),
    undo: <path d="M8.5 5 4.5 9l4 4M4.5 9H14a5.5 5.5 0 0 1 0 11h-3" />,
    image: (
      <>
        <rect x="4" y="5" width="16" height="14" rx="2" />
        <circle cx="9" cy="10" r="1.6" />
        <path d="m4.5 17 4.5-4 3 2.6 3.5-3.6 4 4" />
      </>
    ),
    box: (
      <>
        <path d="M4 8h16v11.5H4zM4 8l2-3.5h12L20 8" />
        <path d="M9.5 12h5" />
      </>
    ),
    swap: <path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7" />,
    hash: <path d="M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h15.5M4 15h15.5" />,
    star: <path d="m12 4 2.4 5 5.4.7-4 3.8 1 5.5-4.8-2.7L7.2 19l1-5.5-4-3.8 5.4-.7L12 4Z" />,
    dots: (
      <>
        <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.6" />
      </>
    ),
  } satisfies Record<IconName, ReactNode>;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
