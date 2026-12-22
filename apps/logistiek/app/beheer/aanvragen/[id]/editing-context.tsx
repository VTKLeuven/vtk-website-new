'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { ActionButton } from '@/components/kit';

/**
 * Staat "Aanvraag bewerken" open? (U7)
 *
 * Het aantal van een lijn stel je op twee plaatsen bij: snel per lijn (M5,
 * `line-decisions.tsx`) en in het volledige formulier (`admin-edit-form.tsx`).
 * Staan ze allebei open, dan heet er twee keer een veld "Aantal: Statafel", en
 * wint wie het laatst opslaat, zonder dat je ziet dat het andere veld iets
 * anders zei. Zolang het formulier openstaat, is het aantal dus enkel daar te
 * wijzigen en tonen de lijnen het als tekst.
 *
 * Bij flesserke (`decision-board.tsx`) liggen dan alle knoppen per lijn stil:
 * het formulier vervangt daar bij het opslaan alle lijnen.
 */
const EditingContext = createContext<{ editing: boolean; setEditing: (value: boolean) => void }>({
  editing: false,
  setEditing: () => {},
});

export function EditingProvider({ children }: { children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  return <EditingContext.Provider value={{ editing, setEditing }}>{children}</EditingContext.Provider>;
}

export function useEditing() {
  return useContext(EditingContext);
}

/** De knop in de kop; het formulier opent eronder en sluit zichzelf. */
export function EditRequestButton() {
  const { editing, setEditing } = useEditing();
  if (editing) return null;
  return (
    <ActionButton variant="light" icon="edit" onClick={() => setEditing(true)}>
      Aanvraag bewerken
    </ActionButton>
  );
}
