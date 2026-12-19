import Link from '@vtk/ui/link';
import { requireManage } from '@/lib/session';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { teamPreferences } from '@/lib/uitleen-server/meldingen';
import { choicesSummary, effectiveChoices } from '@/lib/uitleen-notify';
import { Disclosure } from '@/components/disclosure';
import { NotifyForm } from './notify-form';

export const metadata = { title: 'Meldingen' };

/**
 * Meldingen per teamlid (M21): bovenaan wat jij krijgt, eronder hetzelfde
 * raster voor elk ander teamlid, dichtgeklapt met een regel samenvatting.
 *
 * Een eigen pagina onder Instellingen en geen blok op die pagina: de
 * instellingen gelden voor het hele team, dit voor één persoon.
 */
export default async function MeldingenPage() {
  const session = await requireManage();
  const [settings, team] = await Promise.all([getLogistiekSettings(), teamPreferences(session.user.id)]);
  const withChoices = team.map((member) => ({
    ...member,
    ...effectiveChoices(member.rows, member.addresses, settings.notifyEmails),
  }));
  const me = withChoices.find((member) => member.userId === session.user.id)!;
  const others = withChoices.filter((member) => member.userId !== session.user.id);

  return (
    <div className="grid gap-6">
      <section className="rounded-card border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
        <p className="text-sm">
          <Link href="/beheer/instellingen" className="font-medium text-vtk-muted hover:text-vtk-ink">
            Instellingen
          </Link>
        </p>
        <h2 className="mt-1 text-lg font-semibold tracking-tight text-vtk-ink">Mijn meldingen</h2>
        <p className="mt-2 max-w-2xl text-sm text-vtk-body">
          Kies per soort aanvraag wat je wil horen en wanneer. De mail gaat naar{' '}
          <strong className="font-semibold text-vtk-ink">{me.address}</strong>. Over je eigen aanvragen krijg
          je niets.
        </p>
        <dl className="mt-3 grid max-w-2xl gap-1 text-sm text-vtk-body sm:grid-cols-[7rem_1fr]">
          <dt className="font-semibold text-vtk-ink">Meteen</dt>
          <dd>Een mail per aanvraag, zodra ze binnenkomt.</dd>
          <dt className="font-semibold text-vtk-ink">Per uur</dt>
          <dd>Een bundel van hoogstens een mail per uur. Begint de aanvraag binnen 24 uur, dan wacht ze niet.</dd>
          <dt className="font-semibold text-vtk-ink">Nooit</dt>
          <dd>Geen mail; je ziet de aanvraag in het beheer.</dd>
        </dl>
        <p className="mt-3 max-w-2xl text-xs text-vtk-muted">
          Nieuw en geannuleerd zijn wat de gedeelde lijst ook stuurt; aangepast krijg je enkel als je het hier
          kiest. Zodra je opslaat, beslis je voor elke soort zelf, ook als je adres in de gedeelde lijst op{' '}
          <Link href="/beheer/instellingen" className="underline">
            Instellingen
          </Link>{' '}
          staat: die stuurt jou dan niets meer, zodat je niets twee keer krijgt. Vertrokken er over de aanvragen
          van hetzelfde lid het laatste uur al drie mails meteen, dan wacht de volgende op de bundel, ook bij
          &quot;meteen&quot;.
        </p>
        <div className="mt-4">
          <NotifyForm userId={me.userId} choices={me.choices} inList={me.inList} own={me.own} />
        </div>
      </section>

      <section className="rounded-card border border-vtk-navy/10 bg-vtk-surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">Het team</h2>
        <p className="mt-2 max-w-2xl text-sm text-vtk-body">
          Wie dit werkingsjaar het beheer van Logistiek mag openen. Wie uit het team gaat, krijgt niets meer,
          ook als zijn keuze hier blijft staan.
        </p>
        {others.length === 0 ? (
          <p className="mt-3 text-sm text-vtk-muted">Er staat verder niemand in het team.</p>
        ) : (
          <ul className="mt-4 grid gap-2">
            {others.map((member) => (
              <li key={member.userId}>
                <Disclosure variant="row" title={member.name} summary={choicesSummary(member.choices)}>
                  <p className="mb-3 text-xs text-vtk-muted">
                    Naar {member.address}.{' '}
                    {Object.values(member.own).some(Boolean)
                      ? 'Koos zelf.'
                      : Object.values(member.inList).some(Boolean)
                        ? 'Koos nog niets: wat hier staat, komt uit de gedeelde lijst.'
                        : 'Koos nog niets en staat niet in de gedeelde lijst, dus krijgt geen meldingen.'}
                  </p>
                  <NotifyForm
                    userId={member.userId}
                    name={member.name}
                    choices={member.choices}
                    inList={member.inList}
                    own={member.own}
                  />
                </Disclosure>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
