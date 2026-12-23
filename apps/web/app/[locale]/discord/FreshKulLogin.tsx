"use client";

import { useState } from "react";
import { Button } from "@vtk/ui";
import { signInKul } from "@vtk/auth/client";

export function FreshKulLogin({ next, label, busyLabel }: { next: string; label: string; busyLabel: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void signInKul(next, { fresh: true }).catch(() => setBusy(false));
      }}
    >
      {busy ? busyLabel : label}
    </Button>
  );
}
