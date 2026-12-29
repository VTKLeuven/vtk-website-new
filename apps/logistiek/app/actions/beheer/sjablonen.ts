'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@vtk/db';
import { requireManage } from '@/lib/session';
import { saveError, saveOk, type SaveState } from '@vtk/ui/save-state';
import type { ActionResult } from '@/app/actions/uitleen';
import { templateDepotArticles } from '@/lib/uitleen-server';
import {
  checkTemplateDepotLines,
  mergeTemplateLines,
  parseTemplateLinesJson,
  quotedList,
  templateDepotNotes,
} from '@/lib/request-template';
import { revalidateBeheer } from './shared';

// ---------------------------------------------------------------------------
// Sjablonen
// ---------------------------------------------------------------------------

/**
 * Een bestaande aanvraag bewaren als sjabloon: de lijnen uit de loods en die
 * uit het depot van de provincie (D15), met hetzelfde aantal (`quantity`, wat
 * er nu op de aanvraag staat), dubbele opgeteld.
 *
 * Een cantus bestaat al voor iemand hem als sjabloon wil, en de lijst opnieuw
 * intikken in een leeg scherm is precies het werk dat we willen vermijden.
 *
 * Een artikel uit het depot dat intussen verdween, laat het sjabloon weg, en
 * een aantal boven het maximum van de provincie wordt dat maximum; de melding
 * zegt allebei. Weigeren zou van deze aanvraag nooit meer een sjabloon laten
 * maken: haar lijnen pas je hier niet aan.
 */
export async function saveTemplateFromReservationAction(
  _prev: SaveState,
  formData: FormData
): Promise<SaveState> {
  const session = await requireManage();

  const reservationId = String(formData.get('reservationId') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  if (!name) return saveError('NAME_REQUIRED');

  const reservation = await prisma.uitleenReservation.findUnique({
    // Sjablonen zijn er voor de loods en het depot, niet voor het Theokot.
    where: { id: reservationId, owner: 'LOGISTIEK' },
    select: {
      groupId: true,
      lines: { select: { itemId: true, quantity: true } },
      depotLines: { select: { provincieItemId: true, quantity: true } },
    },
  });
  if (!reservation) return saveError('NOT_FOUND');

  const loods = mergeTemplateLines(reservation.lines.map((line) => ({ id: line.itemId, quantity: line.quantity })));
  const depotInput = mergeTemplateLines(
    reservation.depotLines.map((line) => ({ id: line.provincieItemId, quantity: line.quantity }))
  );
  if (loods.length === 0 && depotInput.length === 0) return saveError('NO_LINES');
  const depot = checkTemplateDepotLines(depotInput, await templateDepotArticles(depotInput.map((line) => line.id)));
  // Enkel depotlijnen, en geen enkel artikel staat nog in hun catalogus.
  if (loods.length === 0 && depot.lines.length === 0) return saveError('DEPOT_GONE');

  await prisma.uitleenRequestTemplate.create({
    data: {
      name: name.slice(0, 120),
      description: description.slice(0, 300) || null,
      groupId: reservation.groupId,
      createdById: session.user.id,
      lines: { create: loods.map((line) => ({ itemId: line.id, quantity: line.quantity })) },
      depotLines: { create: depot.lines },
    },
  });

  revalidateBeheer();
  const notes = templateDepotNotes(depot);
  return saveOk(notes ? `Sjabloon bewaard; het staat nu in het aanvraagformulier. ${notes}` : undefined);
}

/**
 * Een sjabloon met de hand samenstellen of bijwerken: naam, toelichting en de
 * lijst uit de catalogusbrowser, met materiaal uit de loods en uit het depot
 * van de provincie (D15).
 *
 * De weg via een bestaande aanvraag blijft bestaan en blijft de gewone: je maakt
 * een sjabloon meestal omdat je merkt dat dezelfde lijst terugkomt. Maar bij het
 * opzetten van nul bestaat die aanvraag nog niet, en dan drie nepaanvragen
 * indienen en weer opruimen is geen manier van werken.
 *
 * Een artikel uit het depot dat niet (meer) in hun catalogus staat, weigert de
 * opslag met zijn naam: de editor toont enkel wat er is, dus dan stond het
 * tabblad al te lang open. Meer dan het maximum van de provincie wordt dat
 * maximum, zoals de plusknop in de editor al doet; de melding zegt het.
 *
 * Geen post op een handgemaakt sjabloon: die kwam van de aanvraag waaruit het
 * gemaakt werd, en verzinnen welke post erbij hoort maakt het label een gok. Het
 * is toch enkel een label, geen filter.
 */
export async function saveTemplateAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const session = await requireManage();

  const id = String(formData.get('templateId') ?? '').trim();
  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  if (!name) return saveError('NAME_REQUIRED');

  const lines = parseTemplateLinesJson(formData.get('lines'), 'itemId');
  const depotInput = parseTemplateLinesJson(formData.get('depotLines'), 'provincieItemId');
  if (lines.length === 0 && depotInput.length === 0) return saveError('NO_LINES');

  // Enkel bestaande, actieve items: een id uit een verouderd tabblad zou de hele
  // opslag laten falen op een foreign key.
  const known = lines.length
    ? await prisma.uitleenItem.findMany({
        where: { id: { in: lines.map((line) => line.id) }, active: true, owner: 'LOGISTIEK' },
        select: { id: true },
      })
    : [];
  const knownIds = new Set(known.map((item) => item.id));
  const kept = lines.filter((line) => knownIds.has(line.id));

  const depot = checkTemplateDepotLines(depotInput, await templateDepotArticles(depotInput.map((line) => line.id)));
  if (depot.gone.length > 0) {
    return saveError(
      'DEPOT_GONE',
      `${quotedList(depot.gone)} ${depot.gone.length === 1 ? 'staat' : 'staan'} niet meer in de catalogus van de provincie. Haal ${depot.gone.length === 1 ? 'het' : 'ze'} uit het sjabloon, of herlaad de pagina, en sla opnieuw op.`
    );
  }
  if (kept.length === 0 && depot.lines.length === 0) return saveError('NO_LINES');

  const data = {
    name: name.slice(0, 120),
    description: description.slice(0, 300) || null,
  };

  if (id) {
    await prisma.$transaction(async (tx) => {
      await tx.uitleenRequestTemplate.update({ where: { id }, data });
      await tx.uitleenRequestTemplateLine.deleteMany({ where: { templateId: id } });
      await tx.uitleenRequestTemplateLine.createMany({
        data: kept.map((line) => ({ templateId: id, itemId: line.id, quantity: line.quantity })),
      });
      await tx.uitleenRequestTemplateDepotLine.deleteMany({ where: { templateId: id } });
      await tx.uitleenRequestTemplateDepotLine.createMany({
        data: depot.lines.map((line) => ({ templateId: id, ...line })),
      });
    });
  } else {
    await prisma.uitleenRequestTemplate.create({
      data: {
        ...data,
        createdById: session.user.id,
        lines: { create: kept.map((line) => ({ itemId: line.id, quantity: line.quantity })) },
        depotLines: { create: depot.lines },
      },
    });
  }

  revalidateBeheer();
  revalidatePath('/materiaal');
  const notes = templateDepotNotes(depot);
  return saveOk(notes ? `${id ? 'Sjabloon bijgewerkt.' : 'Sjabloon aangemaakt; het staat nu in het aanvraagformulier.'} ${notes}` : undefined);
}

export async function deleteTemplateAction(templateId: string): Promise<ActionResult> {
  await requireManage();
  await prisma.uitleenRequestTemplate.delete({ where: { id: templateId } });
  revalidateBeheer();
  return { ok: true, message: 'Sjabloon verwijderd.' };
}
