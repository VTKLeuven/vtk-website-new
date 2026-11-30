"use client";

import { Input, Label } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { SearchPicker } from "@/components/admin/SearchPicker";
import { ThemedSelect } from "@/components/ui/ThemedSelect";
import type { SaveAction } from "@/lib/saveState";

export type OrderFormValues = {
  id: string;
  orderNumber: string;
  groupId: string;
  calendarEventId: string;
  description: string;
};

/**
 * Een Collect&Go-bestelling melden: het ordernummer, de post die betaalt, en
 * een evenement of een omschrijving. Ook gebruikt op een kasticket, waar Beheer
 * het nummer al kent (`lockedOrderNumber`) en enkel de post en het doel kiest.
 */
export function OrderForm({
  locale,
  action,
  values,
  groups,
  events,
  errorMessages,
  lockedOrderNumber,
  returnTo,
  submitLabel,
}: {
  locale: "nl" | "en";
  action: SaveAction;
  values: OrderFormValues;
  groups: { id: string; name: string; own: boolean }[];
  events: { id: string; title: string; date: string }[];
  errorMessages: Record<string, string>;
  lockedOrderNumber?: string;
  /** Na het bewerken van een bestaande bestelling terug naar dit adres. */
  returnTo?: string;
  submitLabel: string;
}) {
  const nl = locale === "nl";
  const editing = Boolean(values.id);
  const hasOther = groups.some((group) => !group.own);
  return (
    <SaveForm
      action={action}
      className="grid gap-4 sm:grid-cols-2"
      submitLabel={submitLabel}
      savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
      savedMessage={nl ? "Bestelling opgeslagen" : "Order saved"}
      fallbackErrorMessage={nl ? "De bestelling kon niet opgeslagen worden." : "The order could not be saved."}
      errorMessages={errorMessages}
      // Een nieuwe bestelling: het formulier weer leeg, klaar voor de volgende.
      resetOnSuccess={!editing && !lockedOrderNumber}
      disableAutoTranslate
    >
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      {returnTo ? <input type="hidden" name="returnTo" value={returnTo} /> : null}
      <div>
        <Label htmlFor="cg-order-number">{nl ? "Ordernummer" : "Order number"}</Label>
        {lockedOrderNumber ? (
          <>
            <input type="hidden" name="orderNumber" value={lockedOrderNumber} />
            <p id="cg-order-number" className="mt-2 text-sm font-medium tabular-nums">
              {lockedOrderNumber}
            </p>
          </>
        ) : (
          <Input
            id="cg-order-number"
            name="orderNumber"
            inputMode="numeric"
            autoComplete="off"
            required
            defaultValue={values.orderNumber}
            placeholder="42233036"
            aria-describedby="cg-order-number-hint"
          />
        )}
        {lockedOrderNumber ? null : (
          <p id="cg-order-number-hint" className="mt-1 text-xs text-vtk-muted">
            {nl
              ? "Staat in de bevestigingsmail van Collect&Go en bij je bestelling op collectandgo.be."
              : "In the Collect&Go confirmation email and with your order on collectandgo.be."}
          </p>
        )}
      </div>
      <div>
        <Label id="cg-group-label">{nl ? "Post" : "Post"}</Label>
        <ThemedSelect
          name="groupId"
          required
          ariaLabelledBy="cg-group-label"
          defaultValue={values.groupId}
          options={[
            { value: "", label: nl ? "Kies een post" : "Choose a post", disabled: true },
            ...groups.map((group) => ({
              value: group.id,
              label: group.name,
              group: hasOther ? (group.own ? (nl ? "Jouw posten" : "Your posts") : nl ? "Alle posten" : "All posts") : undefined,
            })),
          ]}
        />
      </div>
      <div>
        <Label id="cg-event-label">{nl ? "Evenement" : "Event"}</Label>
        <SearchPicker
          name="calendarEventId"
          defaultValue={values.calendarEventId}
          placeholder={nl ? "Geen evenement" : "No event"}
          searchPlaceholder={nl ? "Zoek een evenement" : "Search an event"}
          ariaLabel={nl ? "Evenement" : "Event"}
          emptyText={(query) => (nl ? `Geen evenement met "${query}".` : `No event matching "${query}".`)}
          options={[
            { value: "", label: nl ? "Geen evenement" : "No event", muted: true },
            ...events.map((event) => ({ value: event.id, label: event.title, hint: event.date })),
          ]}
        />
      </div>
      <div>
        <Label htmlFor="cg-description">{nl ? "Omschrijving" : "Description"}</Label>
        <Input
          id="cg-description"
          name="description"
          maxLength={300}
          defaultValue={values.description}
          aria-describedby="cg-description-hint"
          placeholder={nl ? "bv. drank voor de vergadering" : "e.g. drinks for the meeting"}
        />
        <p id="cg-description-hint" className="mt-1 text-xs text-vtk-muted">
          {nl ? "Verplicht als de bestelling niet bij een evenement op de site hoort." : "Required when the order is not for an event on the site."}
        </p>
      </div>
    </SaveForm>
  );
}
