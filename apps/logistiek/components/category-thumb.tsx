import type { ReactNode } from 'react';

/**
 * Vaste, in-huis getekende SVG-iconen per categorie. Gebruikt als nette default
 * wanneer een catalogusitem (nog) geen foto heeft; matcht op trefwoorden in de
 * categorienaam zodat het blijft werken als het team categorieën hernoemt. Alles
 * navy in de app-stijl; onbekende categorieën vallen terug op een doos.
 */

type IconKey =
  | 'tools'
  | 'deco'
  | 'light'
  | 'sound'
  | 'video'
  | 'stage'
  | 'game'
  | 'learn'
  | 'display'
  | 'access'
  | 'table'
  | 'cook'
  | 'power'
  | 'drink'
  | 'safety'
  | 'clean'
  | 'rope'
  | 'doc'
  | 'flag'
  | 'cantus'
  | 'clothing'
  | 'grid'
  | 'box';

function iconFor(categoryName: string | null | undefined): IconKey {
  const n = (categoryName ?? '').toLowerCase();
  if (/werk|gereedschap|tool/.test(n)) return 'tools';
  if (/decor/.test(n)) return 'deco';
  if (/licht|light|lamp/.test(n)) return 'light';
  if (/geluid|sound|audio/.test(n)) return 'sound';
  if (/video|beeld|scherm|project/.test(n)) return 'video';
  if (/podi|stage/.test(n)) return 'stage';
  if (/spel|sport|game/.test(n)) return 'game';
  if (/educat|boek|learn/.test(n)) return 'learn';
  if (/tentoonstel|expo|display/.test(n)) return 'display';
  if (/toegankelijk|access/.test(n)) return 'access';
  if (/organisat|tafel|stoel|meubel|furniture/.test(n)) return 'table';
  if (/kook|keuken|cater|cook|kitchen/.test(n)) return 'cook';
  if (/elek|stroom|power|kabel/.test(n)) return 'power';
  if (/drank|drink|glaz|beker|bar\b/.test(n)) return 'drink';
  if (/veilig|signal|safety/.test(n)) return 'safety';
  if (/kuis|schoonmaak|clean|poets/.test(n)) return 'clean';
  if (/touw|tape|rope|koord/.test(n)) return 'rope';
  if (/secri|secret|kantoor|papier|doc|admin/.test(n)) return 'doc';
  if (/banner|vlag|flag/.test(n)) return 'flag';
  if (/cantus|bier|beer|pint/.test(n)) return 'cantus';
  if (/kled|kledij|shirt|cloth|textiel/.test(n)) return 'clothing';
  if (/allerlei|divers|misc|varia/.test(n)) return 'grid';
  return 'box';
}

const PATHS: Record<IconKey, ReactNode> = {
  tools: (
    <path d="M14.6 5.4a3.5 3.5 0 0 0-4.5 4.5L4 16v4h4l6.1-6.1a3.5 3.5 0 0 0 4.5-4.5l-2.3 2.3-2-.3-.3-2 2.6-2.3z" />
  ),
  deco: (
    <>
      <path d="M12 3.2l1.9 4.9 4.9 1.9-4.9 1.9L12 16.8l-1.9-4.9L5.2 10l4.9-1.9z" />
      <path d="M18.3 15l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z" />
    </>
  ),
  light: (
    <>
      <path d="M9 17.5h6M10 20.5h4" />
      <path d="M8.8 14.6a6 6 0 1 1 6.4 0c-.5.4-.7.9-.7 1.4h-5c0-.5-.2-1-.7-1.4z" />
    </>
  ),
  video: (
    <>
      <path d="M4 5h16v11H4z" />
      <path d="M12 16v4M8.5 20h7" />
      <path d="M10.5 8.2v4.6l3.8-2.3z" />
    </>
  ),
  stage: (
    <>
      <path d="M3 11h18v3H3z" />
      <path d="M5.5 14v5M18.5 14v5M12 14v5" />
      <path d="M5.5 19 12 14l6.5 5" />
    </>
  ),
  game: (
    <>
      <path d="M5 5h14v14H5z" />
      <path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01" />
    </>
  ),
  learn: (
    <>
      <path d="M12 7c-2-1.4-4.6-1.8-8-1.5v12c3.4-.3 6 .1 8 1.5 2-1.4 4.6-1.8 8-1.5v-12c-3.4-.3-6 .1-8 1.5z" />
      <path d="M12 7v12" />
    </>
  ),
  display: (
    <>
      <path d="M5 4h14v10H5z" />
      <path d="M9.5 14 7 20.5M14.5 14l2.5 6.5M12 14v4" />
    </>
  ),
  access: (
    <>
      <path d="M10.5 4.5h.01" />
      <path d="M10.5 8v5.5h4.5l2 5" />
      <path d="M8 11.2a4.8 4.8 0 1 0 6.3 6" />
    </>
  ),
  table: (
    <>
      <path d="M3 8h18" />
      <path d="M5.5 8v10.5M18.5 8v10.5M5.5 13h13" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5h3l4.5-3.5v12L7 14.5H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6" />
      <path d="M18 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  cook: (
    <>
      <path d="M5 10.5h14V15a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" />
      <path d="M3 12h2M19 12h2" />
      <path d="M8 10.5V9.5a4 4 0 0 1 8 0v1" />
    </>
  ),
  power: <path d="M13 3l-7.5 10H11l-1 8 8.5-10.5H12l1-7.5z" />,
  drink: (
    <>
      <path d="M6.5 4.5h11l-1.1 13.2a2 2 0 0 1-2 1.8H9.6a2 2 0 0 1-2-1.8z" />
      <path d="M7 9.5h10" />
    </>
  ),
  safety: (
    <>
      <path d="M12 4.5 2.8 20h18.4z" />
      <path d="M12 10.5v4" />
      <path d="M12 17.3h.01" />
    </>
  ),
  clean: (
    <>
      <path d="M10 9h4v9.5a1.5 1.5 0 0 1-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M10 9V6.5h-2.5" />
      <path d="M7.5 6.5 5 5" />
      <path d="M5.2 8h-1.2M4.6 5.4l-.8-.8M6 4.4V3.2" />
    </>
  ),
  rope: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3.5h7l3.5 3.5V20.5H7z" />
      <path d="M13.5 3.5V8H18" />
      <path d="M9.5 9.5h3M9.5 12.5h6M9.5 15.5h6" />
    </>
  ),
  flag: (
    <>
      <path d="M6 4.5v15.5" />
      <path d="M6 5h11l-2.2 3.2L17 11.5H6z" />
    </>
  ),
  cantus: (
    <>
      <path d="M8 8h6.5v10a1.5 1.5 0 0 1-1.5 1.5H9.5A1.5 1.5 0 0 1 8 18z" />
      <path d="M14.5 10.5h2A1.5 1.5 0 0 1 18 12v2a1.5 1.5 0 0 1-1.5 1.5h-2" />
      <path d="M8 11h6.5" />
    </>
  ),
  clothing: (
    <path d="M8.6 4 5 6.6l2 3 1.6-1.1V20h6.8V8.5l1.6 1.1 2-3L15.4 4a3.4 3.4 0 0 1-6.8 0z" />
  ),
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.6" />
      <rect x="13" y="4" width="7" height="7" rx="1.6" />
      <rect x="4" y="13" width="7" height="7" rx="1.6" />
      <rect x="13" y="13" width="7" height="7" rx="1.6" />
    </>
  ),
  box: (
    <>
      <path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z" />
      <path d="M4 7.5 12 11.5 20 7.5" />
      <path d="M12 11.5V20.5" />
    </>
  ),
};

/** De tekening alleen, voor in een `Tile` van de kit. */
export function CategoryIcon({
  categoryName,
  className = 'h-6 w-6',
}: {
  categoryName?: string | null;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {PATHS[iconFor(categoryName)]}
    </svg>
  );
}

/** Het vlak in de plaats van een foto. */
export function CategoryThumb({
  categoryName,
  className,
}: {
  categoryName?: string | null;
  className?: string;
}) {
  return (
    <div className={`grid h-full w-full place-items-center bg-vtk-paper-2 ${className ?? ''}`}>
      <CategoryIcon categoryName={categoryName} className="h-[38%] max-h-16 min-h-9 w-auto text-vtk-navy/45" />
    </div>
  );
}
