import { requireManage } from '@/lib/session';
import { getLogistiekSettings } from '@/lib/uitleen-server';
import { teamPreferences } from '@/lib/uitleen-server/meldingen';
import { choicesSummary, effectiveChoices } from '@/lib/uitleen-notify';
import {
  AdminHead,
  BackLink,
  Empty,
  FoldRow,
  Group,
  GroupTitle,
  Meta,
  Panel,
  Section,
  Stack,
  TextLink,
} from '@/components/kit';
import { Avatar } from '@/components/person-avatar';
import { InfoTip } from '@vtk/ui/info-tip';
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
    <Stack>
      <AdminHead
        back={<BackLink href="/beheer/instellingen">Instellingen</BackLink>}
        title="Mijn meldingen"
        note={
          <>
            De mail gaat naar <strong className="font-semibold text-vtk-ink">{me.address}</strong>. Over je eigen
            aanvragen krijg je niets.
          </>
        }
        info={
          <InfoTip label="Hoe de meldingen werken">
            <p>
              Nieuw en geannuleerd zijn wat de gedeelde lijst ook stuurt; aangepast krijg je enkel als je het hier
              kiest.
            </p>
            <p>
              Zodra je opslaat, beslis je voor elke soort zelf, ook als je adres in de gedeelde lijst op Instellingen
              staat: die stuurt jou dan niets meer, zodat je niets twee keer krijgt.
            </p>
            <p>
              Vertrokken er over de aanvragen van hetzelfde lid het laatste uur al drie mails meteen, dan wacht de
              volgende op de bundel, ook bij &quot;meteen&quot;.
            </p>
          </InfoTip>
        }
      />

      <Section>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_19rem] xl:gap-10">
          <NotifyForm userId={me.userId} choices={me.choices} inList={me.inList} own={me.own} />
          <dl className="grid content-start gap-3 text-[13.5px] leading-[1.45] text-vtk-muted [&_dt]:font-semibold [&_dt]:text-vtk-ink">
            <div>
              <dt>Meteen</dt>
              <dd>Een mail per aanvraag, zodra ze binnenkomt.</dd>
            </div>
            <div>
              <dt>Per uur</dt>
              <dd>Hoogstens een mail per uur, gebundeld. Begint de aanvraag binnen 24 uur, dan wacht ze niet.</dd>
            </div>
            <div>
              <dt>Nooit</dt>
              <dd>Geen mail; je ziet de aanvraag in het beheer.</dd>
            </div>
          </dl>
        </div>
      </Section>

      <Group labelledBy="meldingen-team">
        <GroupTitle
          id="meldingen-team"
          title="Het team"
          count={others.length}
          info={
            <InfoTip label="Wie er in deze lijst staat">
              <p>
                Wie dit werkingsjaar het beheer van Logistiek mag openen. Wie uit het team gaat, krijgt niets meer,
                ook als zijn keuze hier blijft staan.
              </p>
            </InfoTip>
          }
        />
        {others.length === 0 ? (
          <Empty>Er staat verder niemand in het team.</Empty>
        ) : (
          <Panel label="Het team">
            {others.map((member) => (
              <FoldRow
                key={member.userId}
                lead={<Avatar name={member.name} />}
                title={member.name}
                meta={<Meta>{choicesSummary(member.choices)}</Meta>}
              >
                <div className="grid gap-4">
                  <p className="text-[13.5px] text-vtk-muted">
                    Naar {member.address}.{' '}
                    {Object.values(member.own).some(Boolean) ? (
                      'Koos zelf.'
                    ) : Object.values(member.inList).some(Boolean) ? (
                      <>
                        Koos nog niets: wat hier staat, komt uit de gedeelde lijst op{' '}
                        <TextLink href="/beheer/instellingen">Instellingen</TextLink>.
                      </>
                    ) : (
                      'Koos nog niets en staat niet in de gedeelde lijst, dus krijgt geen meldingen.'
                    )}
                  </p>
                  <NotifyForm
                    userId={member.userId}
                    name={member.name}
                    choices={member.choices}
                    inList={member.inList}
                    own={member.own}
                  />
                </div>
              </FoldRow>
            ))}
          </Panel>
        )}
      </Group>
    </Stack>
  );
}
