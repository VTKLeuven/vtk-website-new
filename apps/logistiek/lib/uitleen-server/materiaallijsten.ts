import 'server-only';
import { prisma } from '@vtk/db';
import {
  compareByPickup,
  DEFAULT_WEEK_DOWNLOAD_FORMAT,
  isWeekDownloadFormat,
  materialListSelect,
  type WeekDownloadFormat,
} from '@/lib/material-list';

/**
 * Een eigen `Setting`-rij en niet een veld in `logistiek.settings`: dat blok
 * wordt bij elke opslag van "Algemeen" in zijn geheel overschreven, en dit is
 * een los blok op het instellingenscherm met een eigen opslaan.
 */
export const WEEK_DOWNLOAD_SETTING_KEY = 'logistiek.weekDownload';

/** Hoe de week downloadt (D3). Een onbekende waarde wordt de standaard, één PDF. */
export async function getWeekDownloadFormat(): Promise<WeekDownloadFormat> {
  const row = await prisma.setting.findUnique({ where: { key: WEEK_DOWNLOAD_SETTING_KEY } });
  const format = (row?.value as { format?: unknown } | null)?.format;
  return isWeekDownloadFormat(format) ? format : DEFAULT_WEEK_DOWNLOAD_FORMAT;
}

/**
 * Welke aanvragen in de materiaallijsten van een week staan: dezelfde als
 * "Alles afdrukken" per dag (goedgekeurd of afgehaald), met afhaling van maandag
 * tot en met zondag.
 */
function weekWhere(monday: Date, nextMonday: Date) {
  return {
    owner: 'LOGISTIEK' as const,
    pickupDate: { gte: monday, lt: nextMonday },
    status: { in: ['APPROVED' as const, 'PICKED_UP' as const] },
  };
}

export async function materialListsForWeek(monday: Date, nextMonday: Date) {
  const reservations = await prisma.uitleenReservation.findMany({
    where: weekWhere(monday, nextMonday),
    select: materialListSelect,
  });
  return reservations.sort(compareByPickup);
}

export async function countMaterialListsForWeek(monday: Date, nextMonday: Date): Promise<number> {
  return prisma.uitleenReservation.count({ where: weekWhere(monday, nextMonday) });
}
