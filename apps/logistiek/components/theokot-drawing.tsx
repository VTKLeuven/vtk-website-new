import type { ReactNode } from 'react';

/**
 * Tekeningen voor het materiaal van het Theokot, voor wie er (nog) geen foto van
 * oplaadde. Gekozen op trefwoorden in de naam en niet op de id, zodat een nieuw
 * of hernoemd item er ook een krijgt; daarna op de categorie, en anders een doos.
 * Een foto die het Theokot in de inventaris oplaadt, komt in de plaats.
 *
 * Lijnen in `currentColor` en één geel vlak uit het palet, dus ze keren mee om
 * in de donkere modus. Vlak van 48 bij 48.
 */

/** Het ene gele vlak per tekening. */
const accent = { fill: 'var(--yellow)' } as const;
/** Een lichte vulling die vorm geeft zonder een tweede kleur. */
const tint = { fill: 'currentColor', fillOpacity: 0.12 } as const;
/** Een vol punt, zoals een oog van een dobbelsteen. */
const solid = { fill: 'currentColor', stroke: 'none' } as const;

const CARD = <path d="M15 8h18a2.5 2.5 0 0 1 2.5 2.5v27A2.5 2.5 0 0 1 33 40H15a2.5 2.5 0 0 1-2.5-2.5v-27A2.5 2.5 0 0 1 15 8z" {...tint} />;
const BOARD = <rect x="7" y="7" width="34" height="34" rx="3" {...tint} />;

const DRAWINGS = {
  beer: (
    <>
      <path d="M14.8 19h18.4l-1.9 20a2 2 0 0 1-2 1.8H18.7a2 2 0 0 1-2-1.8z" {...accent} />
      <path d="M14.8 19 14 11h20l-.8 8" />
      <path d="M13.5 13.5a4 4 0 0 1 3.4-6 5.5 5.5 0 0 1 10-.8 4.4 4.4 0 0 1 7.4 6.8" />
      <path d="M21 25v9M27 25v9" />
    </>
  ),
  cava: (
    <>
      <path d="M18.4 17h11.2l-.5 5c-.3 4-2.4 6.5-5.1 6.5s-4.8-2.5-5.1-6.5z" {...accent} />
      <path d="M17.5 6h13l-1.4 16c-.3 4-2.4 6.5-5.1 6.5s-4.8-2.5-5.1-6.5z" />
      <path d="M24 28.5V41M17 41h14" />
      <path d="M23 21.5h.01M25.5 18.5h.01" />
    </>
  ),
  wine: (
    <>
      <path d="M13.7 17h20.6c0 6.5-4.3 11-10.3 11s-10.3-4.5-10.3-11z" {...accent} />
      <path d="M15 7h18c1 3 1.3 6.5 1.3 10 0 6.5-4.3 11-10.3 11s-10.3-4.5-10.3-11c0-3.5.3-7 1.3-10z" />
      <path d="M24 28v13M16 41h16" />
    </>
  ),
  longdrink: (
    <>
      <path d="M16.3 18h15.4l-1.2 21a2 2 0 0 1-2 1.9h-9a2 2 0 0 1-2-1.9z" {...accent} />
      <path d="M16.3 18 15.7 10h16.6l-.6 8" />
      <path d="M25 26 30 5l4-1" />
      <rect x="19" y="23" width="6" height="6" rx="1" />
    </>
  ),
  glasses: (
    <>
      <path d="M8 13h14v5a7 7 0 0 1-14 0z" {...accent} />
      <path d="M15 25v13M10 38h10" />
      <path d="M27 16h13l-1.3 20a2 2 0 0 1-2 2h-6.4a2 2 0 0 1-2-2z" {...tint} />
      <path d="M27.5 23h12" />
    </>
  ),
  switch: (
    <>
      <path d="M13 12h22v24H13z" {...tint} />
      <path d="M13 12v24h-2a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z" {...accent} />
      <path d="M35 12v24h2a6 6 0 0 0 6-6V18a6 6 0 0 0-6-6z" />
      <circle cx="9" cy="19" r="1.8" {...solid} />
      <circle cx="39" cy="28" r="1.8" {...solid} />
    </>
  ),
  controller: (
    <>
      <path
        d="M15 14h18c5 0 7.5 4 8.8 11 .9 5-.3 9-3.6 9-3.2 0-4.7-5-7.7-5h-13c-3 0-4.5 5-7.7 5-3.3 0-4.5-4-3.6-9C7.5 18 10 14 15 14z"
        {...tint}
      />
      <path d="M16.5 18.5v6M13.5 21.5h6" />
      <circle cx="31" cy="19.5" r="1.9" {...accent} />
      <circle cx="34.5" cy="23.5" r="1.9" {...accent} />
    </>
  ),
  console: (
    <>
      <rect x="6" y="26" width="26" height="12" rx="3" {...tint} />
      <path d="M11 32h9" />
      <circle cx="26.5" cy="32" r="1.8" {...accent} />
      <path d="M9 21V9h30v12M24 21v5" />
      <path d="M32 33h4a5 5 0 0 0 5-5v-2" />
    </>
  ),
  poolballs: (
    <>
      <circle cx="24" cy="15" r="8" {...accent} />
      <circle cx="15" cy="31" r="8" {...tint} />
      <circle cx="33" cy="31" r="8" />
      <circle cx="24" cy="15" r="3" />
      <path d="M25.5 28.5c4 1.5 10.5 1.5 15 0M25.5 33.5c4 1.5 10.5 1.5 15 0" />
    </>
  ),
  cue: (
    <>
      <path d="M7 39 36.5 8.5l3 3L9.5 41.5a1.8 1.8 0 0 1-2.5-2.5z" {...tint} />
      <path d="m16.5 29.2 3 3" />
      <circle cx="35" cy="34" r="6.5" {...accent} />
    </>
  ),
  table: (
    <>
      <path d="M5 15h38v5H5z" {...accent} />
      <path d="M10 20v20M38 20v20M10 30h28" />
    </>
  ),
  chair: (
    <>
      <path d="M14 7h20v14H14z" {...tint} />
      <path d="M12 25h24v5H12z" {...accent} />
      <path d="M14 21v4M34 21v4M14 30v11M34 30v11" />
    </>
  ),
  stool: (
    <>
      <path d="M13 9h22v5a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2z" {...accent} />
      <path d="M17 16 12 41M31 16l5 25M14.3 30h19.4M24 16v14" />
    </>
  ),
  sofa: (
    <>
      <path d="M11 22v-7a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v7" {...tint} />
      <path d="M12 27h24v7H12z" {...accent} />
      <path d="M12 34v-8a4 4 0 0 0-8 0v9a3 3 0 0 0 3 3h34a3 3 0 0 0 3-3v-9a4 4 0 0 0-8 0v8" />
      <path d="M24 27v7M10 38v3M38 38v3" />
    </>
  ),
  cards: (
    <>
      <path d="m8.5 15.5 13-5 9 24-13 5z" {...tint} />
      <path d="M22.5 9h14a2 2 0 0 1 2 2v24a2 2 0 0 1-2 2h-6" />
      <path d="M31 17.5c2.5-3 5.5 0 3.5 2.5L31 23.5 27.5 20" {...accent} />
    </>
  ),
  dice: (
    <>
      <rect x="6" y="17" width="23" height="23" rx="4" {...tint} />
      <circle cx="12" cy="23" r="1.9" {...solid} />
      <circle cx="17.5" cy="28.5" r="1.9" {...solid} />
      <circle cx="23" cy="34" r="1.9" {...solid} />
      <path d="M22 13 26 8.5a3 3 0 0 1 3.5-.7l10 5a3 3 0 0 1 1.5 3.7l-3.5 10a3 3 0 0 1-3.5 2" {...accent} />
    </>
  ),
  pawns: (
    <>
      <path d="M11 39c0-7 3.5-9 3.5-14h7c0 5 3.5 7 3.5 14z" {...accent} />
      <circle cx="18" cy="18.5" r="6" {...accent} />
      <path d="M29 39h9c0-6-3-8-3-12h-4.5" />
      <path d="M28 17.5a5 5 0 1 1 1 7" />
    </>
  ),
  tiles: (
    <>
      <rect x="8" y="8" width="14" height="14" rx="2" {...accent} />
      <rect x="26" y="8" width="14" height="14" rx="2" />
      <rect x="8" y="26" width="14" height="14" rx="2" />
      <rect x="26" y="26" width="14" height="14" rx="2" {...accent} />
      <path d="m33 11 3.5 4-3.5 4-3.5-4zM15 29l3.5 4-3.5 4-3.5-4z" {...tint} />
    </>
  ),
  twister: (
    <>
      <path d="M8 10h32v28H8z" {...tint} />
      <circle cx="16" cy="18" r="3.5" {...accent} />
      <circle cx="26" cy="18" r="3.5" />
      <circle cx="16" cy="30" r="3.5" />
      <circle cx="26" cy="30" r="3.5" {...accent} />
      <path d="M34 15v18" />
    </>
  ),
  rummikub: (
    <>
      <rect x="6" y="11" width="10" height="16" rx="2" {...tint} />
      <rect x="19" y="11" width="10" height="16" rx="2" {...accent} />
      <rect x="32" y="11" width="10" height="16" rx="2" {...tint} />
      <path d="M10.5 17 12 16v6.5M22.5 17a1.7 1.7 0 1 1 3 1l-3 4.5h3.2M35.5 16h3.2l-1.9 2.5a2 2 0 1 1-1.5 3.6" />
      <path d="M5 32h38l-3 6H8z" />
    </>
  ),
  tower: (
    <>
      <path d="M13 34h22v6H13zM13 20h22v7H13z" {...tint} />
      <path d="M13 27h7v7h-7zM28 27h7v7h-7zM13 13h7v7h-7zM21 13h14v7H21z" />
      <path d="M24 27h12v7H24z" transform="translate(7 0)" {...accent} />
      <path d="M13 6h22v7H13z" />
    </>
  ),
  bingo: (
    <>
      {BOARD}
      <path d="M7 16h34M15.5 16v25M24 16v25M32.5 16v25M7 24.3h34M7 32.6h34" />
      <circle cx="19.8" cy="28.5" r="3" {...accent} />
      <circle cx="28.2" cy="20.2" r="3" {...accent} />
    </>
  ),
  connect4: (
    <>
      <rect x="7" y="9" width="34" height="26" rx="3" {...tint} />
      <circle cx="15" cy="17" r="3.2" />
      <circle cx="24" cy="17" r="3.2" />
      <circle cx="33" cy="17" r="3.2" {...accent} />
      <circle cx="15" cy="27" r="3.2" {...accent} />
      <circle cx="24" cy="27" r="3.2" {...accent} />
      <circle cx="33" cy="27" r="3.2" />
      <path d="M11 35v6M37 35v6" />
    </>
  ),
  slide: (
    <>
      <rect x="6" y="15" width="36" height="18" rx="3" {...tint} />
      <path d="M14 15v18M34 15v18" />
      <circle cx="21" cy="24" r="4" {...accent} />
      <circle cx="29.5" cy="28" r="2.5" />
    </>
  ),
  skull: (
    <>
      <path d="M24 7c9 0 14 6 14 13 0 5-2 8-5 10v6a2 2 0 0 1-2 2H17a2 2 0 0 1-2-2v-6c-3-2-5-5-5-10 0-7 5-13 14-13z" {...tint} />
      <circle cx="18" cy="21" r="3.5" {...accent} />
      <circle cx="30" cy="21" r="3.5" {...accent} />
      <path d="m24 26-1.5 3h3zM21 34v4M27 34v4" />
    </>
  ),
  gem: (
    <>
      <path d="M14 9h20l8 10-18 21L6 19z" {...accent} />
      <path d="M6 19h36M14 9l4 10 6 21 6-21 4-10M18 19l6-10 6 10" />
    </>
  ),
  chess: (
    <>
      <path d="M14 40h21v-4c0-9-1-19-12-24l-1-4-4 4.5C13.5 16 11 20 10 25l3 3.5 5-2 4.5-1c0 4.5-6 6-7 10.5z" {...tint} />
      <circle cx="20" cy="18" r="1.6" {...solid} />
      <path d="M11 40h27" />
      <path d="M31 21c2 4 2.5 8 2.5 12" />
    </>
  ),
  chessboard: (
    <>
      <rect x="7" y="7" width="34" height="34" rx="2" />
      <path d="M15.5 7H24v8.5h-8.5zM32.5 7H41v8.5h-8.5zM7 15.5h8.5V24H7zM24 15.5h8.5V24H24zM15.5 24H24v8.5h-8.5zM32.5 24H41v8.5h-8.5zM7 32.5h8.5V41H7zM24 32.5h8.5V41H24z" {...accent} />
    </>
  ),
  spy: (
    <>
      <path d="M13 20c0-7 2-12 6-12 2 0 3 1.5 5 1.5S27 8 29 8c4 0 6 5 6 12z" {...tint} />
      <path d="M6 21c10-2.5 26-2.5 36 0" />
      <circle cx="16.5" cy="30" r="5.5" {...accent} />
      <circle cx="31.5" cy="30" r="5.5" {...accent} />
      <path d="M22 29.5c1.2-1.2 2.8-1.2 4 0M17 40c4-2 10-2 14 0" />
    </>
  ),
  hexagons: (
    <>
      <path d="m24 6 8 4.6v9.3l-8 4.6-8-4.6v-9.3z" {...accent} />
      <path d="m16 19.9 8 4.6v9.3l-8 4.6-8-4.6v-9.3z" {...tint} />
      <path d="m32 19.9 8 4.6v9.3l-8 4.6-8-4.6v-9.3z" />
    </>
  ),
  pyramid: (
    <>
      <path d="M24 8 44 38H4z" {...tint} />
      <path d="m24 8 7 30M13.5 24h15M8.7 31h20.7M18 17h8.2" />
      <circle cx="38" cy="12" r="4" {...accent} />
    </>
  ),
  island: (
    <>
      <path d="M8 34c3-7 9-10 16-10s13 3 16 10z" {...accent} />
      <path d="M24 24c-.5-5 0-9 2-13" />
      <path d="M26 11c-3-3-7-3-10 0 4-.5 7 0 10 0zM26 11c3-3 7-2.5 9.5 1-4-1-6.5-1.5-9.5-1zM26 11c-1 0-5 1.5-6 6M26 11c2 1 4 3 4 7" />
      <path d="M5 39c3-2 6-2 9 0s6 2 10 0 7-2 10 0 6 2 9 0" />
    </>
  ),
  map: (
    <>
      <path d="M6 12 18 8l12 4 12-4v28l-12 4-12-4-12 4z" {...tint} />
      <path d="M18 8v28M30 12v28" />
      <path d="M24 16.5a4 4 0 0 1 4 4c0 3-4 7-4 7s-4-4-4-7a4 4 0 0 1 4-4z" {...accent} />
    </>
  ),
  train: (
    <>
      <path d="M13 8h22a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" {...tint} />
      <path d="M14 13h20v9H14z" {...accent} />
      <path d="M24 13v9M16 28h.01M32 28h.01M15 34l-5 7M33 34l5 7M12.5 38h23" />
    </>
  ),
  mammoth: (
    <>
      <path d="M8 37V23c0-7 5-12 12-12h6c8 0 13 5 13 12 0 5 3 6 3 10a3 3 0 0 1-6 0v-3" {...tint} />
      <path d="M8 37h6v-7h11v7h6V27" />
      <path d="M31 27c0 5 2 8 6 9" />
      <circle cx="32" cy="20" r="1.6" {...solid} />
      <path d="M17 18c4-3 9-2 10 2s-3 7-7 5" {...accent} />
    </>
  ),
  chips: (
    <>
      <ellipse cx="17" cy="33" rx="11" ry="5" {...accent} />
      <path d="M6 33v-5M28 33v-5M6 28v-5M28 28v-5" />
      <path d="M28 28c0 2.8-5 5-11 5S6 30.8 6 28" />
      <ellipse cx="17" cy="23" rx="11" ry="5" {...tint} />
      <circle cx="34" cy="17" r="8.5" {...accent} />
      <circle cx="34" cy="17" r="4" />
      <path d="M34 8.5V13M34 21v4.5M25.5 17H30M38 17h4.5" />
    </>
  ),
  virus: (
    <>
      <circle cx="24" cy="24" r="10" {...accent} />
      <path d="M24 14V7M24 41v-7M14 24H7M41 24h-7M17 17l-5-5M36 36l-5-5M31 17l5-5M12 36l5-5" />
      <circle cx="21" cy="22" r="1.8" {...solid} />
      <circle cx="27.5" cy="26" r="1.8" {...solid} />
    </>
  ),
  flag: (
    <>
      <path d="M13 41V7" />
      <path d="M13 9h23l-5 7 5 7H13z" {...accent} />
      <path d="M8 41h10" />
      <circle cx="33" cy="35" r="5.5" {...tint} />
      <path d="m33 29.5 2-3" />
    </>
  ),
  wolf: (
    <>
      <path d="m10 8 7 7h14l7-7 1 15-7 9-8 9-8-9-7-9z" {...tint} />
      <path d="m16 23 5 2M32 23l-5 2" />
      <path d="M21 34h6l-3 4z" {...accent} />
      <path d="m10 23 5 5M38 23l-5 5" />
    </>
  ),
  globe: (
    <>
      <circle cx="24" cy="23" r="15" {...tint} />
      <path d="M13 13c4 0 7 2 7 5s-4 3-4 6 3 4 2 8c-5-1-9-5-9-10 0-4 2-7 4-9zM29 9c-2 3 0 5 3 6s2 5 6 5" {...accent} />
      <path d="M27 38c-1-4 1-7 4-7s4-2 6-3M16 43h16" />
    </>
  ),
  pencil: (
    <>
      <path d="M8 36c5-8 8 4 13-2s2-9 7-9" />
      <path d="m22 21 14-14 5 5-14 14-7 2z" {...accent} />
      <path d="m32.5 10.5 5 5" />
      <path d="M8 42h32" />
    </>
  ),
  beaver: (
    <>
      <path d="M11 17a4.5 4.5 0 1 1 6-5 15 15 0 0 1 14 0 4.5 4.5 0 1 1 6 5c2 3 3 6 3 9 0 8-7 13-16 13S8 34 8 26c0-3 1-6 3-9z" {...tint} />
      <circle cx="17.5" cy="22" r="1.8" {...solid} />
      <circle cx="30.5" cy="22" r="1.8" {...solid} />
      <path d="M20 31h8v6h-8z" {...accent} />
      <path d="M24 31v6M21 27h6" />
    </>
  ),
  bean: (
    <>
      <path d="M12 36c-6-7-3-19 6-24 6-3 11 0 11 5 0 6-5 6-5 11 0 6-7 13-12 8z" {...accent} />
      <path d="M16 31c-2-4-1-9 3-12" />
      <path d="M31 40c-1-7 1-12 8-14 1 7-2 12-8 14zM31 40c-1.5 1-2 2-2 3" />
    </>
  ),
  worm: (
    <>
      <path d="M7 34c0-4 5-5 7-2s6 3 7-2 1-13 9-13c6 0 9 4 9 8" />
      <path d="M7 40c4 1 6-1 8-1 8 2 12-3 13-9 .5-4 1-6 3-6s2 3 2 5h6c0-7-2-12-9-12-8 0-8 8-9 13s-5 5-7 2-7-2-7 2z" {...accent} />
      <circle cx="35" cy="22.5" r="1.5" {...solid} />
    </>
  ),
  notepad: (
    <>
      <rect x="9" y="8" width="24" height="32" rx="3" {...tint} />
      <path d="M14 16h6M14 23h6M14 30h6" />
      <path d="m24 15.5 1.5 1.5 3-3M24 22.5l1.5 1.5 3-3" />
      <rect x="28" y="27" width="13" height="13" rx="2.5" {...accent} />
      <circle cx="32" cy="31" r="1.5" {...solid} />
      <circle cx="37" cy="36" r="1.5" {...solid} />
    </>
  ),
  saboteur: (
    <>
      <path d="M8 18C15 9 27 7 38 12" />
      <path d="m21.5 11 4 3L13 40l-5-3z" {...tint} />
      <path d="m27 37 4-7h7l4 7-3.5 3h-8z" {...accent} />
      <path d="M27 37h15" />
    </>
  ),
  adultcards: (
    <>
      {CARD}
      <path d="M18 15h12M18 20h12M18 25h7" />
      <path d="M17 34h7" stroke="var(--yellow)" strokeWidth="4" />
    </>
  ),
  uno: (
    <>
      {CARD}
      <ellipse cx="24" cy="24" rx="7" ry="11" transform="rotate(28 24 24)" {...accent} />
      <path d="M16.5 13v-1M31.5 36v-1" />
    </>
  ),
  explorer: (
    <>
      {BOARD}
      <circle cx="17" cy="17" r="4.5" {...accent} />
      <path d="M27 12.5h9v9h-9z" />
      <path d="m16.5 26.5 5 9h-10z" />
      <path d="m31.5 26.5 1.6 3.2 3.4.5-2.5 2.4.6 3.5-3.1-1.7-3.1 1.7.6-3.5-2.5-2.4 3.4-.5z" {...accent} />
    </>
  ),
  pizzabox: (
    <>
      <path d="M6 27h36v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" {...tint} />
      <path d="M6 27 10 8h28l4 19" />
      <path d="m24 12 7.5 11c-5 2-10 2-15 0z" {...accent} />
      <path d="M22 20h.01M26 19h.01M19 34h10" />
    </>
  ),
  oven: (
    <>
      <rect x="7" y="8" width="34" height="32" rx="3" {...tint} />
      <path d="M7 16h34M13 12h.01M18 12h.01M35 12h.01" />
      <rect x="12" y="21" width="24" height="14" rx="2" />
      <path d="M16 31c2-3 14-3 16 0z" {...accent} />
    </>
  ),
  gloves: (
    <path
      d="M15 41V29l-6-7c-2-3 1-5 3-3l4 4V10a2.3 2.3 0 0 1 4.6 0v9V7.5a2.3 2.3 0 0 1 4.6 0V19V9a2.3 2.3 0 0 1 4.6 0v12-8a2.3 2.3 0 0 1 4.6 0v16l-3 6v6zM15 36h16.5"
      {...accent}
    />
  ),
  projector: (
    <>
      <path d="M15 6h18M24 6v10" />
      <rect x="8" y="16" width="32" height="14" rx="3" {...tint} />
      <circle cx="17" cy="23" r="4" {...accent} />
      <path d="M27 21h8M27 25h5M15 30l-3 10M19 30l3 10" />
    </>
  ),
  stein: (
    <>
      <path d="M5 7c10 5 28 5 38 0" />
      <path d="m10 9 6 1.6-4 5.4zM21 10.9h6l-3 5.6zM32 10.6l6-1.6-2 7z" {...accent} />
      <path d="M13 26h18v14a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2z" {...tint} />
      <path d="M12 26a3.5 3.5 0 0 1 4-5 5 5 0 0 1 9 0 3.8 3.8 0 0 1 7 5z" />
      <path d="M31 28h3a4 4 0 0 1 4 4v2a4 4 0 0 1-4 4h-3M19 31v6M25 31v6" />
    </>
  ),
  grill: (
    <>
      <path d="M6 19h36v5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" {...accent} />
      <path d="M11 27v4h26v-4M14 31v7M34 31v7" />
      <path d="M16 13c-2-2 2-3 0-6M24 13c-2-2 2-3 0-6M32 13c-2-2 2-3 0-6" />
    </>
  ),
  tree: (
    <>
      <path d="m24 9 8 10h-4l7 9h-5l7 8H11l7-8h-5l7-9h-4z" {...tint} />
      <path d="M21 36h6v6h-6z" />
      <path d="m24 3 1.5 3 3.3.5-2.4 2.3.6 3.2-3-1.5-3 1.5.6-3.2-2.4-2.3 3.3-.5z" {...accent} />
      <circle cx="21" cy="25" r="1.6" {...solid} />
      <circle cx="27" cy="31" r="1.6" {...solid} />
    </>
  ),
  bauble: (
    <>
      <circle cx="24" cy="28" r="13" {...accent} />
      <path d="M20 15.5V11h8v4.5M24 11c-3-6 3-6 0 0" />
      <path d="M11.5 25c4 3 8-2 12.5 0s8.5 3 12.5 0M12.5 33c4 3 7-2 11.5 0s8 3 11.5 0" />
    </>
  ),
  lamp: (
    <>
      <path d="M17 8h14l7 16H10z" {...accent} />
      <path d="M24 24v15M15 40h18M31 24v6" />
    </>
  ),
  spray: (
    <>
      <path d="M15 20a7 7 0 0 1 14 0v20H15z" {...tint} />
      <path d="M15 25h14v9H15z" {...accent} />
      <path d="M19 13V8h6v5" />
      <path d="M31 9h.01M36 6h.01M36 12h.01M41 4h.01M41 9h.01M41 14h.01" strokeWidth="3" />
    </>
  ),
  mic: (
    <>
      <circle cx="32" cy="15" r="8.5" {...accent} />
      <path d="m25.5 20.5 2 2L12 38.5a2.8 2.8 0 0 1-4-4L23 18" {...tint} />
      <path d="M26 9.5 37.5 21M24 14l9 9" />
      <path d="M10 8v9M10 8l6-2v9" />
      <circle cx="8" cy="17.5" r="2" {...solid} />
      <circle cx="14" cy="15.5" r="2" {...solid} />
    </>
  ),
  pingpong: (
    <>
      <path d="M8 19C8 11 14 7 20 7s13 5 13 12c0 6-4 10-9 11l-3 1-9-9z" {...tint} />
      <path d="m13 23 8 8M17 27l-8 9 4 4 8-9" />
      <circle cx="36" cy="34" r="5" {...accent} />
    </>
  ),
  straws: (
    <>
      <path d="M12 20h24l-2.5 20h-19z" {...tint} />
      <path d="m18 20-3-14M24 20V5M30 20l3-14" />
      <path d="M12.7 26h22.6l-.8 6H13.5z" {...accent} />
    </>
  ),
  tap: (
    <>
      <path d="M20 14h8v6h9a5 5 0 0 1 5 5v5h-7v-3h-7v13h-8z" {...tint} />
      <path d="M24 14V9" />
      <path d="M17 5h14v4H17z" {...accent} />
      <path d="M38.5 35c2 2.5 2 5 0 5s-2-2.5 0-5zM16 40h16" />
    </>
  ),
  blanket: (
    <>
      <path d="M8 13h27a5 5 0 0 1 5 5v18H13a5 5 0 0 1-5-5z" {...tint} />
      <path d="M8 28a4 4 0 0 1 4-4h28v6H14" {...accent} />
      <path d="M13 36v4M20 36v4M27 36v4M34 36v4M40 36v4M8 19h28" />
    </>
  ),
  kettle: (
    <>
      <path d="M12 19h20l3 19a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z" {...accent} />
      <path d="M12 23 6 19M17 19c0-4 10-4 10 0" />
      <path d="M22 16v-3M31 21c9-3 11 8 3 11" />
    </>
  ),
  shaker: (
    <>
      <path d="M13 19h16l-2.5 20a2 2 0 0 1-2 1.8h-7a2 2 0 0 1-2-1.8z" {...tint} />
      <path d="M14 19c0-4 3-6 4-9h6c1 3 4 5 4 9z" />
      <path d="M18 10V6h6v4" {...accent} />
      <path d="M33 25h11l-5.5 7zM38.5 32v8M35 40h7" {...accent} />
    </>
  ),
  box: (
    <>
      <path d="M24 6 41 14v19l-17 9-17-9V14z" {...tint} />
      <path d="M7 14l17 8 17-8M24 22v20" />
      <path d="m15.5 10 17 8v7l-5 2.5v-7L11 12.2z" {...accent} />
    </>
  ),
} satisfies Record<string, ReactNode>;

type DrawingKey = keyof typeof DRAWINGS;

/** Van specifiek naar algemeen: de eerste die past, wint. */
const RULES: Array<[RegExp, DrawingKey]> = [
  [/bierglas|bierglaz|pint/, 'beer'],
  [/cava|champagne/, 'cava'],
  [/wijn/, 'wine'],
  [/longdrink/, 'longdrink'],
  [/glaz|glas\b/, 'glasses'],
  [/controller/, 'controller'],
  [/switch/, 'switch'],
  [/console|playstation|xbox|wii|\btv\b/, 'console'],
  [/\bkeu/, 'cue'],
  [/pool|biljart/, 'poolballs'],
  [/ping ?pong/, 'pingpong'],
  [/toogstoel|barkruk|kruk/, 'stool'],
  [/stoel|meubel/, 'chair'],
  [/zetel|sofa/, 'sofa'],
  [/tafel/, 'table'],
  [/cards against/, 'adultcards'],
  [/\buno\b/, 'uno'],
  [/poker|texas/, 'chips'],
  [/kaarten|kaartspel/, 'cards'],
  [/erger je niet|ludo/, 'pawns'],
  [/azul/, 'tiles'],
  [/twister/, 'twister'],
  [/rummikub/, 'rummikub'],
  [/jenga/, 'tower'],
  [/bingo/, 'bingo'],
  [/4 op een rij|vier op een rij/, 'connect4'],
  [/schuiver|sjoel/, 'slide'],
  [/black stories/, 'skull'],
  [/bejeweled/, 'gem'],
  [/schaakbord|dambord/, 'chessboard'],
  [/schaak|chec/, 'chess'],
  [/codenames|spion/, 'spy'],
  [/catan/, 'hexagons'],
  [/wonders/, 'pyramid'],
  [/dora/, 'explorer'],
  [/saboteur/, 'saboteur'],
  [/eiland/, 'island'],
  [/ticket to ride|trein/, 'train'],
  [/europa|reis/, 'map'],
  [/paleo/, 'mammoth'],
  [/pandemi/, 'virus'],
  [/stratego/, 'flag'],
  [/weerwol/, 'wolf'],
  [/\brisk\b/, 'globe'],
  [/pictionary/, 'pencil'],
  [/bever/, 'beaver'],
  [/boonanza|bohnanza/, 'bean'],
  [/regenworm/, 'worm'],
  [/clever/, 'notepad'],
  [/pizzadoos|pizzadoz/, 'pizzabox'],
  [/oven/, 'oven'],
  [/handschoen/, 'gloves'],
  [/projector|beamer/, 'projector'],
  [/oktoberfest/, 'stein'],
  [/gourmet/, 'grill'],
  [/kerstboom/, 'tree'],
  [/kerst|versiering/, 'bauble'],
  [/lamp/, 'lamp'],
  [/spray|verf/, 'spray'],
  [/karaoke|micro/, 'mic'],
  [/rietje/, 'straws'],
  [/kraan/, 'tap'],
  [/deken/, 'blanket'],
  [/theekoker|waterkoker|theepot/, 'kettle'],
  [/cocktail|shaker/, 'shaker'],
  [/spel/, 'dice'],
];

function match(text: string | null | undefined): DrawingKey | null {
  const name = (text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** Welke tekening bij een item hoort; de naam eerst, dan zijn categorie. */
export function theokotDrawingKey(name: string, categoryName?: string | null): DrawingKey {
  return match(name) ?? match(categoryName) ?? 'box';
}

export function TheokotDrawing({
  name,
  categoryName,
  className = 'h-7 w-7',
}: {
  /** De naam van het item, of die van een categorie voor een categorietegel. */
  name: string;
  categoryName?: string | null;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {DRAWINGS[theokotDrawingKey(name, categoryName)]}
    </svg>
  );
}

/** Het vlak in de plaats van een foto, op een kaart van de catalogus. */
export function TheokotThumb({ name, categoryName }: { name: string; categoryName?: string | null }) {
  return (
    <div className="grid h-full w-full place-items-center bg-vtk-paper-2">
      <TheokotDrawing name={name} categoryName={categoryName} className="h-[58%] max-h-28 min-h-14 w-auto text-vtk-navy/75" />
    </div>
  );
}
