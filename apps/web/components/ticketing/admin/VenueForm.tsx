"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SaveForm } from "@/components/ui/SaveForm";
import { saveTicketVenueAction } from "@/app/actions/ticketVenues";
import { AddressPicker } from "./AddressPicker";
import type { AdminLocale } from "./format";

export type VenueFormValue = {
  name: string;
  aliases: string[];
  address: string;
  latitude: number;
  longitude: number;
};

/**
 * Eén vaste locatie toevoegen of bewerken. Na het bewaren van een bewerking
 * gaat de pagina terug naar de lijst, zodat een tweede klik op opslaan geen
 * dubbele locatie maakt. Na een nieuwe locatie begint het formulier opnieuw:
 * de adreskiezer houdt haar eigen toestand bij, en die maakt een gewone reset
 * van het formulier niet leeg.
 */
export function VenueForm({
  venue,
  listHref,
  locale,
}: {
  venue: VenueFormValue | null;
  listHref: string;
  locale: AdminLocale;
}) {
  const nl = locale === "nl";
  const router = useRouter();
  const [round, setRound] = useState(0);

  return (
    <SaveForm
      // Een ander item bewerken, of het volgende toevoegen, begint met een vers
      // formulier en een verse adreskiezer.
      key={venue ? `edit:${venue.name}` : `new:${round}`}
      action={saveTicketVenueAction}
      submitLabel={venue ? (nl ? "Wijzigingen opslaan" : "Save changes") : nl ? "Locatie toevoegen" : "Add venue"}
      savingLabel={nl ? "Bezig met opslaan..." : "Saving..."}
      savedMessage={nl ? "Locatie opgeslagen." : "Venue saved."}
      fallbackErrorMessage={nl ? "De locatie kon niet opgeslagen worden." : "The venue could not be saved."}
      errorMessages={{
        INVALID_NAME: nl ? "Geef de locatie een naam." : "Give the venue a name.",
        TOO_MANY_ALIASES: nl
          ? "Hoogstens tien andere namen, elk korter dan 120 tekens."
          : "At most ten other names, each shorter than 120 characters.",
        ADDRESS_REQUIRED: nl ? "Kies een adres voor de locatie." : "Choose an address for the venue.",
        ADDRESS_NOT_FOUND: nl
          ? "Dat adres vonden we niet terug. Kies het uit de lijst onder het adresveld."
          : "We could not find that address. Pick it from the list under the address field.",
        DUPLICATE_VENUE: nl
          ? "Een andere vaste locatie heet al zo, of draagt die naam als andere naam."
          : "Another venue already has that name, or uses it as another name.",
        VENUE_GONE: nl
          ? "Deze locatie bestaat niet meer; iemand anders verwijderde ze net."
          : "This venue no longer exists; someone else just removed it.",
      }}
      onSuccess={venue ? () => router.replace(listHref) : () => setRound((value) => value + 1)}
    >
      {venue ? <input type="hidden" name="originalName" value={venue.name} /> : null}
      <div className="ticket-admin-form-grid">
        <div className="ticket-admin-field">
          <label htmlFor="venue-name">{nl ? "Naam" : "Name"}</label>
          <input id="venue-name" name="name" defaultValue={venue?.name ?? ""} required maxLength={120} autoComplete="off" />
          <small>
            {nl
              ? "Zoals ze in de locatie van een event staat, bv. De Waaiberg. Hoofdletters, een lidwoord en spaties tellen niet mee."
              : "As it appears as an event's location, e.g. De Waaiberg. Capitals, an article and spaces do not matter."}
          </small>
        </div>
        <div className="ticket-admin-field">
          <label htmlFor="venue-aliases">{nl ? "Ook herkend als (optioneel)" : "Also known as (optional)"}</label>
          <input
            id="venue-aliases"
            name="aliases"
            defaultValue={venue?.aliases.join(", ") ?? ""}
            autoComplete="off"
            aria-describedby="venue-aliases-help"
          />
          <small id="venue-aliases-help">
            {nl
              ? "Andere namen voor dezelfde plek, gescheiden door komma's, bv. een afkorting of de oude naam."
              : "Other names for the same place, separated by commas, such as an abbreviation or the old name."}
          </small>
        </div>
        <AddressPicker
          defaultAddress={venue?.address}
          defaultLatitude={venue?.latitude}
          defaultLongitude={venue?.longitude}
          locale={locale}
          label={nl ? "Adres" : "Address"}
          emptyHint={
            nl
              ? "Kies het adres uit de lijst: met de coördinaten komt de walletpas vanzelf op het vergrendelscherm bij aankomst."
              : "Pick the address from the list: with its coordinates the wallet pass surfaces on the lock screen on arrival."
          }
        />
      </div>
    </SaveForm>
  );
}
