import Link from '@vtk/ui/link';
import { prisma } from '@vtk/db';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { choicesSummary, effectiveChoices } from '@/lib/uitleen-notify';

/**
 * "Mijn meldingen" op /beheer/instellingen (M21): wat je nu krijgt in één
 * regel, en de weg naar de pagina waar je het kiest. Een eigen blok, zodat de
 * instellingen van het team en die van jezelf niet door elkaar lopen.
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
    <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="max-w-prose">
          <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">Mijn meldingen</h2>
          <p className="mt-1 text-sm text-vtk-muted">{choicesSummary(choices)}</p>
        </div>
        <Link
          href="/beheer/instellingen/meldingen"
          className="inline-flex h-10 items-center rounded-full border border-vtk-navy/15 px-4 text-sm font-medium text-vtk-ink hover:bg-vtk-paper"
        >
          Meldingen kiezen
        </Link>
      </div>
    </section>
  );
}
