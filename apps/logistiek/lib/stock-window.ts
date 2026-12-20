/**
 * Hoeveel materiaal er in een periode al vastligt, en waar dat niet meer past.
 *
 * Puur, zonder database: `reservationConflicts()` (de detailpagina van een
 * aanvraag) en het weekoverzicht in `/beheer/kalender` (M19, M22) rekenen met
 * dezelfde regel, en die regel is hier zonder Postgres te testen.
 *
 * De regel is die van het goedkeuren (`reservedQuantities`): een aanvraag loopt
 * per **hele dag**, met beide grenzen inbegrepen. Wat op woensdag teruggebracht
 * wordt, is woensdag niet vrij, dus een aanvraag die woensdag afhaalt, botst
 * ermee. Tellen gebeurt over alles wat het venster raakt, ook als twee van die
 * aanvragen elkaar zelf niet raken: zo weigert het goedkeuren ook, en een
 * overzicht dat "past" zegt waar de goedkeuring "bezet" zegt, is erger dan geen
 * overzicht.
 */

export type StockWindow = { from: Date; to: Date };

export type WindowLine = { itemId: string; quantity: number; lineStatus?: string };

export type WindowReservation<L extends WindowLine = WindowLine> = {
  id: string;
  pickupDate: Date;
  returnDate: Date;
  lines: L[];
};

/** Twee periodes van hele dagen overlappen, grenzen inbegrepen. */
export function periodsOverlap(a: StockWindow, b: StockWindow): boolean {
  return a.from <= b.to && a.to >= b.from;
}

function periodOf(reservation: { pickupDate: Date; returnDate: Date }): StockWindow {
  return { from: reservation.pickupDate, to: reservation.returnDate };
}

/** Hoeveel stuks van dit item een aanvraag vraagt, over al haar lijnen heen. */
export function quantityOf(reservation: { lines: WindowLine[] }, itemId: string): number {
  return reservation.lines
    .filter((line) => line.itemId === itemId)
    .reduce((sum, line) => sum + line.quantity, 0);
}

/**
 * De lijnen die voorraad vasthouden: alles behalve een afgewezen lijn (M3). Een
 * afgewezen tafel op een verder goedgekeurde aanvraag blijft op de aanvraag
 * staan, met de reden erbij, maar gaat niet mee.
 */
export function holdingLines<L extends WindowLine>(lines: L[]): L[] {
  return lines.filter((line) => line.lineStatus !== 'REJECTED');
}

export type TakenInWindow<R> = {
  /** Som van de stuks over alle aanvragen die het venster raken. */
  quantity: number;
  /** Die aanvragen, in de volgorde waarin ze binnenkwamen, met hun aantal. */
  takenBy: Array<{ reservation: R; quantity: number }>;
};

/**
 * Per item: hoeveel de aanvragen die dit venster raken samen vasthouden, en
 * welke dat zijn.
 *
 * `reservations` is al gefilterd op status (welke statussen tellen, verschilt
 * per scherm) en op lijnen (zie {@link holdingLines}); dit kijkt enkel naar de
 * datums. Wie één aanvraag doorrekent, sluit ze uit met `excludeId`, anders botst
 * ze met zichzelf.
 */
export function takenInWindow<R extends WindowReservation>(
  window: StockWindow,
  reservations: readonly R[],
  opts: { excludeId?: string; itemIds?: readonly string[] } = {}
): Map<string, TakenInWindow<R>> {
  const only = opts.itemIds ? new Set(opts.itemIds) : null;
  const taken = new Map<string, TakenInWindow<R>>();
  for (const reservation of reservations) {
    if (reservation.id === opts.excludeId) continue;
    if (!periodsOverlap(window, periodOf(reservation))) continue;
    const itemIds = [...new Set(reservation.lines.map((line) => line.itemId))];
    for (const itemId of itemIds) {
      if (only && !only.has(itemId)) continue;
      const quantity = quantityOf(reservation, itemId);
      const entry = taken.get(itemId) ?? { quantity: 0, takenBy: [] };
      entry.quantity += quantity;
      entry.takenBy.push({ reservation, quantity });
      taken.set(itemId, entry);
    }
  }
  return taken;
}

// ---------------------------------------------------------------------------
// Krapte in een week (M19, M22)
// ---------------------------------------------------------------------------

/** Wat het weekoverzicht van een aanvraag nodig heeft om te rekenen. */
export type ShortageReservation = WindowReservation<WindowLine & { itemName: string }> & {
  status: string;
};

/** Statussen die in de krapte meetellen: open aanvragen ook, want daar gaat het om. */
export const SHORTAGE_STATUSES = ['REQUESTED', 'APPROVED', 'PICKED_UP'] as const;

/** Goedgekeurd of afgehaald: wat het goedkeuren nu al als bezet ziet. */
const APPROVED_STATUSES = new Set(['APPROVED', 'PICKED_UP']);

export type ItemShortage<R> = {
  itemId: string;
  itemName: string;
  stock: number;
  /**
   * Het meeste dat tegelijk nodig is: voor de aanvraag waar het het krapst is,
   * haar eigen aantal plus alles wat in haar periode al vastligt.
   */
  needed: number;
  /** Hetzelfde, enkel met goedgekeurde en afgehaalde aanvragen. */
  neededApproved: number;
  fits: boolean;
  /** Zou het passen zonder de open aanvragen? Dan beslist het goedkeuren nog. */
  fitsWithoutOpen: boolean;
  /** De aanvragen van deze week met dit item, met hun aantal. */
  requests: Array<{ reservation: R; quantity: number; open: boolean }>;
};

/**
 * Per item dat deze week in meer dan één aanvraag zit (of in één aanvraag die
 * alleen al te veel vraagt): hoeveel er tegelijk nodig is tegenover de voorraad.
 *
 * - `week` is het venster dat je bekijkt; `inWeek` zijn de aanvragen die het
 *   raken. Enkel hun items komen in de lijst.
 * - `pool` is alles waarmee ze kunnen botsen, ook buiten de week: een aanvraag
 *   van vrijdag tot dinsdag botst ook met wat op maandag erna afgehaald wordt.
 *   Standaard gelijk aan `inWeek`.
 * - Afgewezen en geannuleerde aanvragen, en afgewezen lijnen, tellen niet.
 *
 * Gesorteerd: eerst wat niet past, dan op naam.
 */
export function weekShortages<R extends ShortageReservation>(
  week: StockWindow,
  inWeek: readonly R[],
  stock: ReadonlyMap<string, number>,
  pool: readonly R[] = inWeek
): Array<ItemShortage<R>> {
  const counting = (status: string) => (SHORTAGE_STATUSES as readonly string[]).includes(status);
  const holding = (list: readonly R[]) =>
    list
      .filter((reservation) => counting(reservation.status))
      .map((reservation) => ({ ...reservation, lines: holdingLines(reservation.lines) }))
      .filter((reservation) => reservation.lines.length > 0);

  const subjects = holding(inWeek).filter((reservation) => periodsOverlap(week, periodOf(reservation)));
  const others = holding(pool);
  const approvedOthers = others.filter((reservation) => APPROVED_STATUSES.has(reservation.status));
  const original = new Map(inWeek.map((reservation) => [reservation.id, reservation]));

  const names = new Map<string, string>();
  const holders = new Map<string, Array<(typeof subjects)[number]>>();
  for (const reservation of subjects) {
    for (const line of reservation.lines) {
      if (!names.has(line.itemId)) names.set(line.itemId, line.itemName);
      const list = holders.get(line.itemId) ?? [];
      if (!list.includes(reservation)) list.push(reservation);
      holders.set(line.itemId, list);
    }
  }

  const result: Array<ItemShortage<R>> = [];
  for (const [itemId, list] of holders) {
    const itemStock = stock.get(itemId) ?? 0;
    let needed = 0;
    let neededApproved = 0;
    for (const reservation of list) {
      const own = quantityOf(reservation, itemId);
      const window = periodOf(reservation);
      const all = takenInWindow(window, others, { excludeId: reservation.id, itemIds: [itemId] });
      needed = Math.max(needed, own + (all.get(itemId)?.quantity ?? 0));
      if (APPROVED_STATUSES.has(reservation.status)) {
        const approved = takenInWindow(window, approvedOthers, { excludeId: reservation.id, itemIds: [itemId] });
        neededApproved = Math.max(neededApproved, own + (approved.get(itemId)?.quantity ?? 0));
      }
    }
    if (list.length < 2 && needed <= itemStock) continue;
    result.push({
      itemId,
      itemName: names.get(itemId) ?? itemId,
      stock: itemStock,
      needed,
      neededApproved,
      fits: needed <= itemStock,
      fitsWithoutOpen: neededApproved <= itemStock,
      requests: list
        .slice()
        .sort((a, b) => a.pickupDate.getTime() - b.pickupDate.getTime())
        .map((reservation) => ({
          reservation: original.get(reservation.id)!,
          quantity: quantityOf(reservation, itemId),
          open: reservation.status === 'REQUESTED',
        })),
    });
  }

  return result.sort((a, b) => Number(a.fits) - Number(b.fits) || a.itemName.localeCompare(b.itemName, 'nl'));
}

/**
 * Flesserke heeft geen datumvenster (D1): een aanvraag houdt haar flessen vast
 * van het indienen tot het terugbrengen, wanneer ze ook valt. Per item dat deze
 * week in meer dan één aanvraag zit: alles wat nu gereserveerd is tegenover de
 * voorraad. Rood is hier zeldzaam, want het indienen houdt dit al tegen; het
 * gebeurt wanneer de voorraad intussen gecorrigeerd werd.
 */
export function flesserkeWeekShortages<R extends { id: string; status: string; flesserkeLines: Array<{ flesserkeItemId: string; itemName: string; quantity: number }> }>(
  inWeek: readonly R[],
  stock: ReadonlyMap<string, number>,
  reservedTotal: ReadonlyMap<string, number>
): Array<{
  itemId: string;
  itemName: string;
  stock: number;
  needed: number;
  fits: boolean;
  requests: Array<{ reservation: R; quantity: number; open: boolean }>;
}> {
  const holders = new Map<string, { name: string; list: Array<{ reservation: R; quantity: number }> }>();
  for (const reservation of inWeek) {
    if (!(SHORTAGE_STATUSES as readonly string[]).includes(reservation.status)) continue;
    for (const line of reservation.flesserkeLines) {
      const entry = holders.get(line.flesserkeItemId) ?? { name: line.itemName, list: [] };
      const existing = entry.list.find((item) => item.reservation.id === reservation.id);
      if (existing) existing.quantity += line.quantity;
      else entry.list.push({ reservation, quantity: line.quantity });
      holders.set(line.flesserkeItemId, entry);
    }
  }
  return [...holders.entries()]
    .map(([itemId, entry]) => {
      const itemStock = stock.get(itemId) ?? 0;
      const needed = reservedTotal.get(itemId) ?? entry.list.reduce((sum, item) => sum + item.quantity, 0);
      return {
        itemId,
        itemName: entry.name,
        stock: itemStock,
        needed,
        fits: needed <= itemStock,
        requests: entry.list.map((item) => ({ ...item, open: item.reservation.status === 'REQUESTED' })),
      };
    })
    .filter((item) => item.requests.length > 1 || !item.fits)
    .sort((a, b) => Number(a.fits) - Number(b.fits) || a.itemName.localeCompare(b.itemName, 'nl'));
}
