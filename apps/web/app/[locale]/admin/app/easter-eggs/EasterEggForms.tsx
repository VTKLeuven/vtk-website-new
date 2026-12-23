"use client";

import { useState } from "react";
import { SaveForm } from "@/components/ui/SaveForm";
import { UserSearchField, type SearchUser } from "@/app/[locale]/admin/(leden)/leden/UserSearchField";
import {
  addStudyCoupleAction,
  grantStudySecretBuildingAction,
  removeStudyCoupleAction,
  removeStudyKringSashAction,
  revokeStudySecretBuildingAction,
  setStudyKringSashAction,
} from "../actions";

const errors = (nl: boolean) => ({
  INVALID_USER: nl ? "Kies eerst iemand uit de lijst." : "Pick someone from the list first.",
  SAME_USER: nl ? "Kies twee verschillende mensen." : "Pick two different people.",
  ALREADY_COUPLED: nl ? "Een van beiden staat al in een koppel." : "One of them is already in a couple.",
  INVALID_SASH: nl ? "Dat lint bestaat niet." : "That sash does not exist.",
  INVALID_BUILDING: nl ? "Dat gebouw bestaat niet." : "That building does not exist.",
});

/** Een koppel toevoegen: twee mensen zoeken. */
export function CoupleForm({ nl }: { nl: boolean }) {
  const [a, setA] = useState<SearchUser | null>(null);
  const [b, setB] = useState<SearchUser | null>(null);
  const [resetKey, setResetKey] = useState(0);
  return (
    <SaveForm
      action={addStudyCoupleAction}
      submitLabel={nl ? "Koppel toevoegen" : "Add couple"}
      savingLabel={nl ? "Bezig..." : "Saving..."}
      savedMessage={nl ? "Het koppel is toegevoegd." : "The couple is added."}
      submitDisabled={!a || !b}
      errorMessages={errors(nl)}
      fallbackErrorMessage={nl ? "Toevoegen lukte niet." : "Adding failed."}
      onSuccess={() => {
        setA(null);
        setB(null);
        setResetKey((key) => key + 1);
      }}
      className="flex flex-wrap items-end gap-3"
    >
      {a ? <input type="hidden" name="a" value={a.id} /> : null}
      {b ? <input type="hidden" name="b" value={b.id} /> : null}
      <UserSearchField key={`a${resetKey}`} label={nl ? "Eén" : "One"} selected={a} onSelect={setA} />
      <UserSearchField key={`b${resetKey}`} label={nl ? "En de ander" : "And the other"} selected={b} onSelect={setB} />
    </SaveForm>
  );
}

/** Iemand een kringlint geven. */
export function KringSashForm({ nl, options }: { nl: boolean; options: { key: string; name: string }[] }) {
  const [user, setUser] = useState<SearchUser | null>(null);
  const [resetKey, setResetKey] = useState(0);
  return (
    <SaveForm
      action={setStudyKringSashAction}
      submitLabel={nl ? "Toevoegen" : "Add"}
      savingLabel={nl ? "Bezig..." : "Saving..."}
      savedMessage={nl ? "Het lint is gegeven." : "The sash is granted."}
      submitDisabled={!user}
      errorMessages={errors(nl)}
      fallbackErrorMessage={nl ? "Toevoegen lukte niet." : "Adding failed."}
      onSuccess={() => {
        setUser(null);
        setResetKey((key) => key + 1);
      }}
      resetOnSuccess={false}
      className="flex flex-wrap items-end gap-3"
    >
      {user ? <input type="hidden" name="userId" value={user.id} /> : null}
      <UserSearchField key={resetKey} label={nl ? "Wie" : "Who"} selected={user} onSelect={setUser} />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">{nl ? "Lint" : "Sash"}</span>
        <select name="key" className="h-10 rounded-xl border border-zinc-300 bg-white px-3">
          {options.map((option) => (
            <option key={option.key} value={option.key}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
    </SaveForm>
  );
}

/** Iemand buiten het praesidium een verborgen gebouw geven. */
export function SecretBuildingForm({ nl, building }: { nl: boolean; building: string }) {
  const [user, setUser] = useState<SearchUser | null>(null);
  const [resetKey, setResetKey] = useState(0);
  return (
    <SaveForm
      action={grantStudySecretBuildingAction}
      submitLabel={nl ? "Toevoegen" : "Add"}
      savingLabel={nl ? "Bezig..." : "Saving..."}
      savedMessage={nl ? "Die persoon ziet het gebouw nu in Blokken." : "This person now sees the building in Blokken."}
      submitDisabled={!user}
      errorMessages={errors(nl)}
      fallbackErrorMessage={nl ? "Toevoegen lukte niet." : "Adding failed."}
      onSuccess={() => {
        setUser(null);
        setResetKey((key) => key + 1);
      }}
      resetOnSuccess={false}
      className="flex flex-wrap items-end gap-3"
    >
      <input type="hidden" name="key" value={building} />
      {user ? <input type="hidden" name="userId" value={user.id} /> : null}
      <UserSearchField key={resetKey} label={nl ? "Wie" : "Who"} selected={user} onSelect={setUser} />
    </SaveForm>
  );
}

const REMOVE_ACTIONS = {
  couple: removeStudyCoupleAction,
  sash: removeStudyKringSashAction,
  building: revokeStudySecretBuildingAction,
};

/** Een rij weghalen: een koppel uit elkaar, een lint terugnemen, of een verborgen gebouw. */
export function RemoveButton({
  kind,
  userId,
  building,
  nl,
}: {
  kind: keyof typeof REMOVE_ACTIONS;
  userId: string;
  building?: string;
  nl: boolean;
}) {
  return (
    <SaveForm
      action={REMOVE_ACTIONS[kind]}
      submitLabel={nl ? "Verwijderen" : "Remove"}
      submitVariant="ghost"
      submitSize="sm"
      savingLabel={nl ? "Bezig..." : "Removing..."}
      savedMessage={nl ? "Verwijderd." : "Removed."}
      fallbackErrorMessage={nl ? "Verwijderen lukte niet." : "Removing failed."}
      className="inline-flex"
    >
      <input type="hidden" name="userId" value={userId} />
      {building ? <input type="hidden" name="key" value={building} /> : null}
    </SaveForm>
  );
}
