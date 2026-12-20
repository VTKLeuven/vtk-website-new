'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Staat "Aanvraag bewerken" open? Dan liggen de knoppen per lijn stil (zoals U7
 * bij materiaal): het formulier vervangt bij het opslaan alle lijnen, en een
 * aantal dat je intussen per lijn wijzigde, zou het overschrijven of door het
 * formulier overschreven worden. Twee plaatsen voor hetzelfde aantal, en wie
 * het laatst opslaat wint.
 */
const EditLockContext = createContext<{ editing: boolean; setEditing: (editing: boolean) => void }>({
  editing: false,
  setEditing: () => {},
});

export function EditLockProvider({ children }: { children: ReactNode }) {
  const [editing, setEditing] = useState(false);
  const value = useMemo(() => ({ editing, setEditing }), [editing]);
  return <EditLockContext.Provider value={value}>{children}</EditLockContext.Provider>;
}

export function useEditLock() {
  return useContext(EditLockContext);
}
