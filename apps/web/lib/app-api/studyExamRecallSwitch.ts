import "server-only";

import { prisma } from "@vtk/db";

/**
 * De schakelaar van "Wat vroegen ze?" (Admin › IT › Configuration, enkel superadmins).
 *
 * **Standaard uit**: zonder rij, of met iets anders dan `{ on: true }`, bestaat de functie voor
 * niemand. Home vraagt niets, er vertrekt geen melding, de route antwoordt `NOT_FOUND` en de
 * schakelaar staat niet bij Meldingen. De app en Burgieclan tonen enkel wat vtk.be hun geeft, dus
 * omzetten werkt meteen, zonder update.
 *
 * Wat iemand al instuurde, gaat ook na het uitzetten nog naar Burgieclan (`retryExamRecalls`):
 * de app zei toen dat het onderweg was.
 */
export const STUDY_EXAM_RECALL_SETTING = "blokken.examenvragen";

export async function examRecallSwitchedOn(): Promise<boolean> {
  const row = await prisma.setting.findUnique({ where: { key: STUDY_EXAM_RECALL_SETTING } });
  return (row?.value as { on?: unknown } | null | undefined)?.on === true;
}

export async function switchExamRecall(on: boolean): Promise<void> {
  await prisma.setting.upsert({
    where: { key: STUDY_EXAM_RECALL_SETTING },
    create: { key: STUDY_EXAM_RECALL_SETTING, value: { on } },
    update: { value: { on } },
  });
}
