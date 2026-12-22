import type { CSSProperties } from 'react';
import { InfoTip } from '@vtk/ui/info-tip';
import { addDriverFromGroupAction } from '@/app/actions/beheer';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import {
  FoldGroup,
  FoldRow,
  Group,
  GroupTitle,
  Notice,
  Panel,
  People,
  Person,
  Status,
  Tile,
} from '@/components/kit';
import type { GroupDrivers } from '@/lib/uitleen-server';

/**
 * Wie er per post en werkgroep chauffeur is (F4.10).
 *
 * Het andere eind van F4.9. Sinds die ronde is de keuzelijst bij een
 * doorgegeven rit de doorsnede van de post en de chauffeurslijst, en een post
 * waarvan niemand in die lijst staat, krijgt er geen. Wie dat leest terwijl de
 * rit er al ligt, weet nog altijd niet wie hij dan moet toevoegen, en dat is
 * precies wat hier staat: dezelfde doorsnede, per post, vóór er een rit aan
 * hangt.
 *
 * **Eén lijst en niet één per post.** De knop hieronder zet iemand in dezelfde
 * chauffeurslijst als de picker bovenaan; hij is daarna ook bij de andere posten
 * kiesbaar. Een chauffeur van Sport alleen bestaat niet, en dat staat er met
 * zoveel woorden bij: een knop onder een postnaam belooft anders iets kleiners
 * dan ze doet.
 */

const TILE_COLUMN = { '--kit-lead-width': '30px', '--kit-lead-width-small': '30px' } as CSSProperties;

function memberWord(count: number): string {
  return count === 1 ? 'lid' : 'leden';
}

function GroupRow({ group }: { group: GroupDrivers }) {
  const total = group.drivers.length + group.others.length;
  const parts = {
    lead: (
      <Tile size="small" tone={group.drivers.length === 0 ? 'quiet' : undefined}>
        {group.drivers.length}
      </Tile>
    ),
    title: group.name,
    meta:
      group.drivers.length > 0
        ? group.drivers.map((driver) => driver.name).join(', ')
        : 'Kan zelf geen chauffeur aanduiden op een rit die je doorgeeft.',
    side:
      group.drivers.length === 0 ? (
        <Status tone="wait" icon="alert">
          Nog geen chauffeur
        </Status>
      ) : (
        <Status tone="ok">
          {group.drivers.length} van de {total} {memberWord(total)}
        </Status>
      ),
  };

  // Ook deze rij klapt open: zonder pijl schuift haar laatste kolom uit de lijn van de andere.
  if (group.others.length === 0) {
    return (
      <FoldRow {...parts}>
        <p className="kit-quiet">Iedereen staat al in de chauffeurslijst; er is niemand om toe te voegen.</p>
      </FoldRow>
    );
  }

  return (
    <FoldRow {...parts}>
      <h4 className="kit-block-title">
        Chauffeur toevoegen ({group.others.length} {memberWord(group.others.length)} nog niet)
      </h4>
      <div className="max-w-md">
        <People>
          {group.others.map((member) => (
            <Person
              key={member.id}
              name={member.name}
              // Een icoonknop en geen tekst: dit is een rij-actie, en de kop
              // erboven zegt al wat er gebeurt. De naam zit in de tooltip, anders
              // leest een screenreader tien keer dezelfde zin.
              actions={
                <ConfirmActionButton
                  label={`Chauffeur maken: ${member.name}`}
                  icon={<LogisticsIcon name="plus" className="h-4 w-4" />}
                  successMessage={`${member.name} staat nu in de chauffeurslijst.`}
                  action={addDriverFromGroupAction.bind(null, member.id)}
                  confirm={false}
                />
              }
            />
          ))}
        </People>
      </div>
    </FoldRow>
  );
}

/**
 * Posten, werkgroepen of jaarwerkingen, dichtgeklapt achter een kop die zegt
 * hoeveel er nog geen chauffeur hebben (M4 uit de audit van november 2026).
 * Open stonden de drie lijsten op een telefoon samen twee schermen lang onder de
 * chauffeurslijst.
 */
function GroupSection({ title, groups, empty }: { title: string; groups: GroupDrivers[]; empty: string }) {
  // Niets om open te klappen: dan gewoon de kop en de zin.
  if (groups.length === 0) {
    return <GroupTitle as="h3" title={title} count={0} note={empty} />;
  }
  const missing = groups.filter((group) => group.drivers.length === 0).length;
  return (
    <FoldGroup
      title={title}
      count={groups.length}
      note={
        missing === 0
          ? 'overal staat al iemand in de chauffeurslijst'
          : `${missing} van de ${groups.length} zonder chauffeur`
      }
    >
      <Panel>
        {groups.map((group) => (
          <GroupRow key={group.id} group={group} />
        ))}
      </Panel>
    </FoldGroup>
  );
}

export function GroupDriverList({ groups }: { groups: GroupDrivers[] }) {
  const posts = groups.filter((group) => group.type === 'PRAESIDIUM');
  const workgroups = groups.filter((group) => group.type === 'WERKGROEP');
  const yearly = groups.filter((group) => group.type === 'JAARWERKING');
  // Het getal dat de reden van dit scherm is: zoveel posten kunnen vandaag geen
  // chauffeur aanduiden op een rit die ze krijgen.
  const withoutDriver = groups.filter((group) => group.drivers.length === 0).length;

  return (
    <div style={TILE_COLUMN}>
      <Group labelledBy="chauffeurs-per-post">
        <GroupTitle
          id="chauffeurs-per-post"
          title="Per post en werkgroep"
          info={
            <InfoTip label="Waarom deze lijst per post?">
              <p>
                Geef je een rit door aan een post, dan kiest die post een chauffeur uit haar eigen leden die in de
                chauffeurslijst staan. Hier staat per post wie dat zijn.
              </p>
              <p>
                Iemand toevoegen zet hem in diezelfde ene lijst: hij is daarna ook bij de andere posten kiesbaar en ziet
                zijn ritten onder &quot;Mijn ritten&quot;. Wie in welke post zit, beheer je op vtk.be.
              </p>
            </InfoTip>
          }
        />
        {withoutDriver > 0 ? (
          <Notice size="small" icon="driver">
            Bij {withoutDriver} van de {groups.length} posten, werkgroepen en jaarwerkingen staat nog niemand in de
            chauffeurslijst.
          </Notice>
        ) : null}

        <GroupSection title="Posten" groups={posts} empty="Geen enkele post heeft dit werkingsjaar al leden." />
        <GroupSection
          title="Werkgroepen"
          groups={workgroups}
          empty="Geen enkele werkgroep heeft dit werkingsjaar al leden."
        />
        {/* Enkel wanneer er een jaarwerking met leden is: de meeste krijgen hun
            ploeg pas laat in het jaar, en een lege sectie zegt dan niets. */}
        {yearly.length > 0 ? (
          <GroupSection
            title="Jaarwerkingen"
            groups={yearly}
            empty="Geen enkele jaarwerking heeft dit werkingsjaar al leden."
          />
        ) : null}
      </Group>
    </div>
  );
}
