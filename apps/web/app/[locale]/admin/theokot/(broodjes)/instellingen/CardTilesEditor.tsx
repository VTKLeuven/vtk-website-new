"use client";

import { useId, useState } from "react";
import { Button, Input } from "@vtk/ui";
import { IconButton } from "@/components/ui/IconButton";
import { CloseIcon } from "@/components/ui/icons";
import {
  CARD_TILE_AMOUNTS_MAX,
  CARD_TILE_ITEMS_MAX,
  CARD_TILE_LABEL_MAX,
  type CardTiles,
} from "@/lib/theokotCardTiles";

const asInput = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2).replace(".", ","));

// Enkel om rijen uit elkaar te houden; een teller per pagina volstaat.
let keySeq = 0;
const newKey = () => ++keySeq;

type AmountRow = { key: number; value: string };
type ItemRow = { key: number; label: string; price: string };

/** Een veld voor een bedrag in euro, met het eurosymbool ervoor. */
function EuroInput({
  id,
  name,
  value,
  onChange,
  placeholder,
  label,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="relative w-24 shrink-0">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-vtk-muted"
      >
        €
      </span>
      <Input
        id={id}
        name={name}
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        className="pl-7 tabular-nums"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/**
 * De velden voor de tegels van de SumUp-kassa, binnen het `SaveForm` van
 * `CardTilesCard`. Rijen weghalen bewaart nog niets: dat doet pas "Opslaan".
 */
export function CardTilesEditor({ nl, tiles }: { nl: boolean; tiles: CardTiles }) {
  const baseId = useId();
  const [amounts, setAmounts] = useState<AmountRow[]>(() =>
    tiles.amounts.map((cents) => ({ key: newKey(), value: asInput(cents) })),
  );
  const [items, setItems] = useState<ItemRow[]>(() =>
    tiles.items.map((item) => ({ key: newKey(), label: item.label, price: asInput(item.cents) })),
  );

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-vtk-ink">{nl ? "Bedragen" : "Amounts"}</legend>
        <p className="mb-2 text-sm text-vtk-muted">
          {nl
            ? `Hoogstens ${CARD_TILE_AMOUNTS_MAX}, van klein naar groot. "Ander…" staat er altijd bij.`
            : `At most ${CARD_TILE_AMOUNTS_MAX}, smallest first. "Other…" is always there.`}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {amounts.map((row, index) => (
            <div key={row.key} className="flex items-center gap-1">
              <EuroInput
                id={`${baseId}-amount-${row.key}`}
                name="amount"
                value={row.value}
                placeholder="1,50"
                label={nl ? `Bedrag ${index + 1}` : `Amount ${index + 1}`}
                onChange={(value) =>
                  setAmounts((current) => current.map((r) => (r.key === row.key ? { ...r, value } : r)))
                }
              />
              <IconButton
                label={nl ? "Weghalen" : "Remove"}
                srLabel={nl ? `Weghalen: bedrag ${row.value || index + 1}` : `Remove: amount ${row.value || index + 1}`}
                onClick={() => setAmounts((current) => current.filter((r) => r.key !== row.key))}
              >
                <CloseIcon />
              </IconButton>
            </div>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={amounts.length >= CARD_TILE_AMOUNTS_MAX}
            onClick={() => setAmounts((current) => [...current, { key: newKey(), value: "" }])}
          >
            {nl ? "+ Bedrag" : "+ Amount"}
          </Button>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-vtk-ink">{nl ? "Knoppen voor waarvoor" : "Buttons for what"}</legend>
        <p className="mb-2 max-w-prose text-sm text-vtk-muted">
          {nl
            ? "De prijs mag leeg blijven. Met een prijs zet één klik op de knop het item meteen op het ticket (worstenbroodje, 1,50); zonder kiest de knop eerst de naam en zet de volgende bedragtegel het erbij (snack)."
            : "The price may stay empty. With a price one click adds the item straight to the ticket (sausage roll, 1.50); without one the button picks the name first and the next amount tile adds it (snack)."}
        </p>
        {items.length > 0 ? (
          <div className="mb-1 flex gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-vtk-muted" aria-hidden="true">
            <span className="w-48 max-w-[50%]">{nl ? "Naam" : "Name"}</span>
            <span className="w-24">{nl ? "Prijs" : "Price"}</span>
          </div>
        ) : null}
        <ul className="space-y-2">
          {items.map((row, index) => (
            <li key={row.key} className="flex items-center gap-2">
              <div className="w-48 max-w-[50%] shrink">
                <label htmlFor={`${baseId}-label-${row.key}`} className="sr-only">
                  {nl ? `Naam van knop ${index + 1}` : `Name of button ${index + 1}`}
                </label>
                <Input
                  id={`${baseId}-label-${row.key}`}
                  name="itemLabel"
                  autoComplete="off"
                  maxLength={CARD_TILE_LABEL_MAX}
                  placeholder={nl ? "cola" : "coke"}
                  value={row.label}
                  onChange={(event) =>
                    setItems((current) =>
                      current.map((r) => (r.key === row.key ? { ...r, label: event.target.value } : r)),
                    )
                  }
                />
              </div>
              <EuroInput
                id={`${baseId}-price-${row.key}`}
                name="itemPrice"
                value={row.price}
                placeholder={nl ? "leeg" : "empty"}
                label={nl ? `Prijs van knop ${index + 1} (mag leeg)` : `Price of button ${index + 1} (optional)`}
                onChange={(price) =>
                  setItems((current) => current.map((r) => (r.key === row.key ? { ...r, price } : r)))
                }
              />
              <IconButton
                label={nl ? "Weghalen" : "Remove"}
                srLabel={nl ? `Weghalen: ${row.label || `knop ${index + 1}`}` : `Remove: ${row.label || `button ${index + 1}`}`}
                onClick={() => setItems((current) => current.filter((r) => r.key !== row.key))}
              >
                <CloseIcon />
              </IconButton>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          disabled={items.length >= CARD_TILE_ITEMS_MAX}
          onClick={() => setItems((current) => [...current, { key: newKey(), label: "", price: "" }])}
        >
          {nl ? "+ Knop" : "+ Button"}
        </Button>
      </fieldset>
    </div>
  );
}
