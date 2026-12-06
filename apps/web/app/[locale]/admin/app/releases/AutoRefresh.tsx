"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Ververst de lijst met builds zolang er een loopt of net gestart is. Een build
 * duurt tien tot veertig minuten; elke twintig seconden is genoeg, en enkel
 * wanneer het tabblad zichtbaar is.
 */
export function AutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => clearInterval(id);
  }, [active, router]);
  return null;
}
