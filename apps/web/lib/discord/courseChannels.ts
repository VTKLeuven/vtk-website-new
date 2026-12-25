import "server-only";
import { z } from "zod";
import { prisma } from "@vtk/db";

/**
 * De vakkanalen die een lid los kan bijkiezen. De bot meldt ze zelf, zodat een
 * nieuw vak op Discord hier vanzelf verschijnt. Enkel wat ook met de rol "Alle
 * vakken" opengaat staat erin, dus nooit een kanaal van het bestuur of een POC.
 */
const SETTING = "discord.courseChannels";
/** Discord laat maar een beperkt aantal uitzonderingen per kanaal toe; wie meer wil, neemt "Alle vakken". */
export const MAX_EXTRA_CHANNELS = 30;

export const courseChannelsSchema = z
  .array(z.object({ id: z.string().regex(/^\d{15,22}$/), name: z.string().min(1).max(100), category: z.string().max(100) }))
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
