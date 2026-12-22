'use client';

import { useState } from 'react';
import { deleteTemplateAction } from '@/app/actions/beheer';
import { ActionButton, AdminHead, Empty, Group, IconButton, Meta, MetaLine, Panel, Row, Stack, Tag, Tile } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { InfoTip } from '@vtk/ui/info-tip';
import { TemplateContents } from '@/app/materiaal/template-contents';
import { TemplateEditor, type TemplateDraft } from './template-editor';
import type { AdminRequestTemplate } from '@/lib/uitleen-server';
import type { CatalogSource } from '@/lib/catalog-entry';

/**
 * De sjablonen: vaste materiaallijsten die leden in één klik in het
 * aanvraagformulier zetten.
 *
 * Er zijn twee wegen om er een te maken, en dat is met opzet. Vanaf een bestaande
 * aanvraag ("Bewaar als sjabloon" op de aanvraagpagina) is de gewone: je maakt
 * een sjabloon meestal omdat je merkt dat dezelfde lijst terugkomt. Met de hand
 * is voor het opzetten van nul, want dan bestaat die aanvraag nog niet en zou je
 * nepaanvragen moeten indienen om eraan te geraken.
 */
export function TemplatesManager({
  templates,
  sources,
}: {
  templates: AdminRequestTemplate[];
  /** De loods en het depot van de provincie (D15). */
  sources: CatalogSource[];
}) {
  /** `null` = niets open, `'new'` = een nieuw sjabloon, anders een template-id. */
  const [editing, setEditing] = useState<string | null>(null);

  const draftFor = (template: AdminRequestTemplate): TemplateDraft => ({
    id: template.id,
    name: template.name,
    description: template.description ?? '',
    // Enkel lijnen die nog in de catalogus staan: de kiezer kent de andere niet.
    // Ze vallen bij het opslaan weg, en de editor zegt welke.
    quantities: Object.fromEntries(
      template.lines.filter((line) => line.item.active).map((line) => [line.itemId, line.quantity])
    ),
    depotQuantities: Object.fromEntries(
      template.depotLines
        .filter((line) => line.provincieItem.missingSince === null)
        .map((line) => [line.provincieItemId, line.quantity])
    ),
    dropped: {
      loods: template.lines.filter((line) => !line.item.active).map((line) => line.item.name),
      depot: template.depotLines
        .filter((line) => line.provincieItem.missingSince !== null)
        .map((line) => line.provincieItem.name),
    },
  });

  return (
    <Stack>
      <AdminHead
        title="Sjablonen"
        note="Vaste materiaallijsten die leden bovenaan het aanvraagformulier in één klik invullen."
        info={
          <InfoTip label="Hoe sjablonen werken">
            <p>
              Een sjabloon bevat enkel materiaal, uit de loods en uit het depot van de provincie: geen datums, geen
              evenement.
            </p>
            <p>
              Maak er een met de hand, of vanaf een aanvraag die vaker terugkomt met &ldquo;Bewaar als
              sjabloon&rdquo;.
            </p>
          </InfoTip>
        }
        actions={
          editing === null ? (
            <ActionButton icon="plus" onClick={() => setEditing('new')}>
              Nieuw sjabloon
            </ActionButton>
          ) : null
        }
      />

      {editing === 'new' ? (
        <TemplateEditor sources={sources} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />
      ) : null}

      <Group>
        {templates.length === 0 && editing === 'new' ? null : templates.length === 0 ? (
          <Empty>
            Nog geen sjablonen. Maak er een met &ldquo;Nieuw sjabloon&rdquo;, of bewaar een aanvraag die vaker
            terugkomt als sjabloon.
          </Empty>
        ) : (
          <Panel label="Sjablonen">
            {templates.map((template) => {
              const open = editing === template.id;
              const inactive = template.lines.filter((line) => !line.item.active).length;
              const gone = template.depotLines.filter((line) => line.provincieItem.missingSince !== null).length;
              return (
                <Row
                  key={template.id}
                  lead={<Tile icon="template" />}
                  title={template.name}
                  tags={template.group ? <Tag>{template.group.nameNl}</Tag> : null}
                  meta={template.description ? <Meta>{template.description}</Meta> : null}
                  actions={
                    <>
                      <IconButton
                        icon={open ? 'close' : 'edit'}
                        size="small"
                        label={open ? 'Sluiten' : 'Aanpassen'}
                        srLabel={`${open ? 'Sluiten' : 'Aanpassen'}: ${template.name}`}
                        aria-expanded={open}
                        onClick={() => setEditing(open ? null : template.id)}
                      />
                      <ConfirmActionButton
                        label={`Verwijderen: ${template.name}`}
                        confirmLabel="Verwijderen"
                        icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
                        action={deleteTemplateAction.bind(null, template.id)}
                        successMessage="Sjabloon verwijderd."
                        destructive
                        dialogTitle="Sjabloon verwijderen?"
                        dialogDescription={`"${template.name}" verdwijnt uit het aanvraagformulier. Aanvragen die er ooit mee gestart zijn, blijven gewoon bestaan; een sjabloon vult enkel het formulier in.`}
                      />
                    </>
                  }
                  below={
                    <div className="grid gap-2.5">
                      {/* Twee groepen zodra er iets uit het depot bij is, zoals
                          in "Jouw aanvraag" (D15). Geen prijzen. */}
                      {template.lines.length + template.depotLines.length === 0 ? (
                        <p className="text-[13.5px] text-vtk-muted">Geen items</p>
                      ) : (
                        <TemplateContents
                          locale="nl"
                          loods={template.lines.map((line) => ({ name: line.item.name, quantity: line.quantity }))}
                          depot={template.depotLines.map((line) => ({
                            name: line.provincieItem.name,
                            quantity: line.quantity,
                          }))}
                        />
                      )}
                      {inactive + gone > 0 ? (
                        <MetaLine>
                          {inactive > 0 ? (
                            <Meta icon="alert" tone="warn">
                              {inactive === 1
                                ? '1 item staat niet meer in de catalogus en wordt overgeslagen.'
                                : `${inactive} items staan niet meer in de catalogus en worden overgeslagen.`}
                            </Meta>
                          ) : null}
                          {gone > 0 ? (
                            <Meta icon="alert" tone="warn">
                              {gone === 1
                                ? '1 artikel staat niet meer in de catalogus van de provincie en wordt overgeslagen.'
                                : `${gone} artikels staan niet meer in de catalogus van de provincie en worden overgeslagen.`}
                            </Meta>
                          ) : null}
                        </MetaLine>
                      ) : null}
                      {open ? (
                        <TemplateEditor
                          sources={sources}
                          initial={draftFor(template)}
                          onDone={() => setEditing(null)}
                          onCancel={() => setEditing(null)}
                        />
                      ) : null}
                    </div>
                  }
                />
              );
            })}
          </Panel>
        )}
      </Group>
    </Stack>
  );
}
