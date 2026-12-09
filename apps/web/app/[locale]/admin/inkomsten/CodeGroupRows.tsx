"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Een hoofdrekening in het overzicht van /admin/inkomsten: één rij met de som
 * van haar codes, en de regels per code eronder, dicht tot je erop klikt
 * (`codeGroups.ts`). Twee `<tbody>`s, want een tabel mag er meer hebben: zo
 * heeft `aria-controls` een element om naar te wijzen, en blijven de regels
 * in de HTML staan terwijl ze dicht zijn.
 *
 * De knop is de tabstop; een klik ergens anders op de rij klapt ook open, zoals
 * `LinkedRow` een rij laat navigeren.
 */
export function CodeGroupRows({
  code,
  name,
  srDetail,
  openTitle,
  closeTitle,
  cells,
  children,
}: {
  code: string;
  name: string;
  /** Voor een screenreader na de code: welke rekening, en hoeveel codes eronder. */
  srDetail: string;
  openTitle: string;
  closeTitle: string;
  /** De bedragen van de groep. */
  cells: ReactNode;
  /** De regels per code, als `<tr>`. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  function onRowClick(event: MouseEvent<HTMLTableRowElement>) {
    // De knop klapt zelf; een link in de rij (er is er geen, maar toch) ook niet.
    if ((event.target as Element).closest("a, button")) return;
    // Wie een bedrag selecteert, wil het kopiëren.
    if (window.getSelection()?.toString()) return;
    setOpen((value) => !value);
  }

  return (
    <>
      <tbody>
        <tr className="vtk-income-group border-b border-vtk-blue/8" onClick={onRowClick}>
          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              title={open ? closeTitle : openTitle}
              onClick={() => setOpen((value) => !value)}
              // 28px hoog: onder de zoom van 90% op een laptop nog 25px (WCAG
              // 2.5.8). De negatieve marge houdt de rij even hoog als de andere.
              className="-mx-1 -my-1 flex min-h-7 w-fit items-center gap-1 rounded px-1"
            >
              <ChevronDown
                aria-hidden="true"
                size={16}
                className={`shrink-0 text-vtk-muted transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
              />
              {code}
              <span className="sr-only">{`, ${srDetail}`}</span>
            </button>
          </td>
          <td className="px-3 py-2">{name}</td>
          {cells}
        </tr>
      </tbody>
      {/* De regels dragen zelf `vtk-income-sub` (inspringing en papiergrond, vtk-admin.css). */}
      <tbody id={panelId} hidden={!open}>
        {children}
      </tbody>
    </>
  );
}
