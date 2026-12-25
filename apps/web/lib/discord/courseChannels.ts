import "server-only";
import { z } from "zod";
import { prisma } from "@vtk/db";

/**
 * De vakkanalen die een lid los kan bijkiezen. De bot meldt ze zelf, zodat een
 * nieuw vak op Discord hier vanzelf verschijnt. Enkel wat ook met de rol "Alle
 * vakken" opengaat staat erin, dus nooit een kanaal van het bestuur of een POC.
 */
const SETTING = "discord.courseChannels";
/** Wie meer wil, neemt "Alle vakken". */
export const MAX_EXTRA_CHANNELS = 30;
/** Discord laat 1000 rollen en leden samen toe in de rechten van een kanaal (foutcode 30060). */
export const CHANNEL_CAPACITY = 1000;
/** Vanaf hier waarschuwen we het beheer: geef het vak dan een eigen rol. */
const CROWDED_AT = CHANNEL_CAPACITY * 0.8;
/** We stoppen vroeger dan Discord, zodat er plaats blijft voor rollen en moderatoren. */
const FULL_AT = CHANNEL_CAPACITY - 50;

export const courseChannelsSchema = z
  .array(z.object({ id: z.string().regex(/^\d{15,22}$/), name: z.string().min(1).max(100), category: z.string().max(100), used: z.number().int().min(0).default(0) }))
  .max(500);
export type CourseChannel = z.infer<typeof courseChannelsSchema>[number];

export async function saveCourseChannels(channels: CourseChannel[]): Promise<void> {
  await prisma.setting.upsert({ where: { key: SETTING }, create: { key: SETTING, value: channels }, update: { value: channels } });
}

export async function courseChannels(): Promise<CourseChannel[]> {
  const parsed = courseChannelsSchema.safeParse((await prisma.setting.findUnique({ where: { key: SETTING } }))?.value);
  return parsed.success ? parsed.data : [];
}

/** Enkel kanalen die nu in de lijst staan, zonder dubbels. */
export function cleanChannelChoice(values: readonly string[], channels: readonly CourseChannel[]): string[] {
  const known = new Set(channels.map((channel) => channel.id));
  return [...new Set(values)].filter((id) => known.has(id));
}

export function channelsByCategory(channels: readonly CourseChannel[]): [category: string, channels: CourseChannel[]][] {
  const groups = new Map<string, CourseChannel[]>();
  for (const channel of channels) groups.set(channel.category, [...(groups.get(channel.category) ?? []), channel]);
  return [...groups];
}

export const isFull = (channel: CourseChannel) => channel.used >= FULL_AT;

export function crowdedChannels(channels: readonly CourseChannel[]): CourseChannel[] {
  return channels.filter((channel) => channel.used >= CROWDED_AT).sort((a, b) => b.used - a.used);
}

/** Volle vakken die er nu bij komen; wie er al in zit, mag blijven. */
export function newlyChosenFull(chosen: readonly string[], current: readonly string[], channels: readonly CourseChannel[]): CourseChannel[] {
  return channels.filter((channel) => isFull(channel) && chosen.includes(channel.id) && !current.includes(channel.id));
}
