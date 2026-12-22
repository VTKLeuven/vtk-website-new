import { prisma } from '@vtk/db';
import { Meta, Row, Tile } from '@/components/kit';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { choicesSummary, effectiveChoices } from '@/lib/uitleen-notify';

/**
 * "Mijn meldingen" op /beheer/instellingen (M21): wat je nu krijgt in één
 * regel, en de weg naar de pagina waar je het kiest. Een rij onder "Voor
 * jezelf", zodat de instellingen van het team en die van jezelf niet door
 * elkaar lopen.
 */
export async function MyNotificationsCard({ userId }: { userId: string }) {
  const [settings, user] = await Promise.all([
    getLogistiekSettings(),
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        personalEmail: true,
        uitleenNotifyPreferences: { select: { kind: true, event: true, timing: true } },
      },
    }),
  ]);
  if (!user) return null;
  const addresses = [user.email, user.personalEmail].filter((value): value is string => Boolean(value));
  const { choices } = effectiveChoices(user.uitleenNotifyPreferences, addresses, settings.notifyEmails);

  return (
    <Row
      href="/beheer/instellingen/meldingen"
      lead={<Tile icon="mail" />}
      title="Mijn meldingen"
      meta={<Meta>{choicesSummary(choices)}</Meta>}
    />
  );
}
