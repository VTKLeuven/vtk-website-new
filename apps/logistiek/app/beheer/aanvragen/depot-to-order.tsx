import { Group, GroupTitle, IconAnchor, Meta, Panel, Row, Tag, Tile } from '@/components/kit';
import { depotToOrderText, type DepotOrderGroup, type DepotOrderLine } from '@/lib/depot';
import { shortPeriod } from '@/lib/kit-dates';
import { InfoTip } from '@vtk/ui/info-tip';
import { CopyTextButton } from './copy-text-button';

/**
 * "Te bestellen bij de provincie" (D14): elk artikel uit het depot dat
 * toegekend is op een goedgekeurde aanvraag en nog niet besteld, per balie.
 * Logistiek bestelt het daarna zelf op de site van de provincie, met het account
 * van VTK; de site bestelt niets. Met een knop om de lijst als platte tekst te
 * kopiëren.
 */
export function DepotToOrder({ groups }: { groups: DepotOrderGroup<DepotOrderLine & { itemUrl: string }>[] }) {
  const lines = groups.flatMap((group) => group.lines.map((line) => ({ ...line, balie: group.warehouse })));
  return (
    <Group labelledBy="depot-te-bestellen">
      <GroupTitle
        id="depot-te-bestellen"
        title="Te bestellen bij de provincie"
        count={lines.length}
        countTone="yellow"
        info={
          <InfoTip label="Hoe bestel je bij de provincie?">
            Goedgekeurd uit het depot, nog niet besteld. Bestel op de site van de provincie met het account van VTK en
            vink daarna &quot;Besteld&quot; aan bij de aanvraag.
          </InfoTip>
        }
        action={<CopyTextButton text={depotToOrderText(groups)} label="Kopieer als tekst" />}
      />
      <Panel>
        {lines.map((line) => (
          <Row
            key={line.id}
            href={`/beheer/aanvragen/${line.reservationId}`}
            lead={<Tile>{line.quantity}×</Tile>}
            title={line.itemName}
            tags={
              line.balie ? (
                <Tag icon="building">Balie {line.balie}</Tag>
              ) : (
                <Tag tone="warn" icon="building">
                  Nog geen balie gekozen
                </Tag>
              )
            }
            meta={
              <>
                <Meta icon="reservation" strong label="Periode">
                  {shortPeriod(line.reservation.pickupDate, line.reservation.returnDate, 'nl', { dateOnly: true })}
                </Meta>
                <Meta icon="hash">nr. {line.rentMagicId}</Meta>
              </>
            }
            middle={`${line.reservation.requester}: ${line.reservation.eventName}`}
            actions={
              <IconAnchor
                icon="external"
                href={line.itemUrl}
                target="_blank"
                rel="noreferrer"
                label="Op de site van de provincie"
                srLabel={`Op de site van de provincie: ${line.itemName} (opent in een nieuw tabblad)`}
              />
            }
          />
        ))}
      </Panel>
    </Group>
  );
}
