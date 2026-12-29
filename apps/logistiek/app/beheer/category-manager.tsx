'use client';

import type { ComponentProps } from 'react';
import type { ActionResult } from '@/app/actions/uitleen';
import { Disclosure } from '@/components/disclosure';
import { Field, IconButton, Quiet, Section, fieldClass } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { SaveForm } from '@/components/ui/save-form';
import type { Owner } from '@/lib/owner';

type Category = { id: string; name: string; sortIndex: number; updatedAt: Date };

/**
 * De categorieën van een catalogus: toevoegen, hernoemen, verplaatsen en
 * weghalen. Inventaris en Flesserke hebben elk hun eigen lijst en hun eigen
 * acties, maar hetzelfde formulier.
 */
export function CategoryManager({
  id,
  categories,
  itemCount,
  retired,
  owner,
  placeholder,
  saveAction,
  errorMessages,
  remove,
  onClose,
}: {
  id: string;
  /** Enkel de actieve. */
  categories: ReadonlyArray<Category>;
  itemCount: (categoryId: string) => number;
  /** "2 categorieën staan niet meer in de catalogus." */
  retired?: string;
  /** Van wie de nieuwe categorie wordt; weggelaten bij flesserke. */
  owner?: Owner;
  /** Een voorbeeld in het naamveld. */
  placeholder?: string;
  saveAction: ComponentProps<typeof SaveForm>['action'];
  errorMessages: Record<string, string>;
  remove: {
    label: string;
    done: string;
    dialogTitle: string;
    action: (categoryId: string) => Promise<ActionResult>;
  };
  onClose: () => void;
}) {
  return (
    <Section
      id={id}
      title="Categorieën"
      note="Een lager volgnummer staat hoger in de lijst."
      action={<IconButton icon="close" size="small" label="Categorieën sluiten" onClick={onClose} />}
    >
      <SaveForm
        action={saveAction}
        submitLabel="Categorie toevoegen"
        savingLabel="Toevoegen..."
        savedMessage="Categorie toegevoegd."
        errorMessages={errorMessages}
        className="grid gap-4"
      >
        {owner ? <input type="hidden" name="owner" value={owner} /> : null}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
          <Field label="Nieuwe categorie">
            <input type="text" name="name" placeholder={placeholder} className={fieldClass} />
          </Field>
          <Field label="Volgorde">
            <input type="number" name="sortIndex" defaultValue={0} className={fieldClass} />
          </Field>
        </div>
      </SaveForm>

      {categories.length === 0 ? (
        <div className="mt-5 border-t border-vtk-navy/10 pt-4">
          <Quiet>Er zijn nog geen categorieën.</Quiet>
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-vtk-navy/10 border-t border-vtk-navy/10">
          {categories.map((category) => {
            const count = itemCount(category.id);
            return (
              <li key={category.id} className="py-1.5">
                <Disclosure variant="plain" title={category.name} summary={count === 1 ? '1 item' : `${count} items`}>
                  <div className="grid gap-4 pb-3">
                    <SaveForm
                      action={saveAction}
                      submitLabel="Opslaan"
                      savingLabel="Opslaan..."
                      savedMessage="Categorie opgeslagen."
                      errorMessages={errorMessages}
                      className="grid gap-4"
                    >
                      <input type="hidden" name="id" value={category.id} />
                      <input type="hidden" name="expectedUpdatedAt" value={category.updatedAt.toISOString()} />
                      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
                        <Field label="Naam">
                          <input type="text" name="name" defaultValue={category.name} className={fieldClass} />
                        </Field>
                        <Field label="Volgorde">
                          <input
                            type="number"
                            name="sortIndex"
                            defaultValue={category.sortIndex}
                            className={fieldClass}
                          />
                        </Field>
                      </div>
                    </SaveForm>
                    <div>
                      <ConfirmActionButton
                        label={remove.label}
                        srLabel={`${remove.label}: ${category.name}`}
                        successMessage={remove.done}
                        action={remove.action.bind(null, category.id)}
                        destructive
                        dialogTitle={remove.dialogTitle}
                        dialogDescription="De categorie verdwijnt; haar items blijven bestaan en verhuizen naar ‘Overig’."
                      />
                    </div>
                  </div>
                </Disclosure>
              </li>
            );
          })}
        </ul>
      )}
      {retired ? <p className="mt-2 text-[13px] text-vtk-muted">{retired}</p> : null}
    </Section>
  );
}
