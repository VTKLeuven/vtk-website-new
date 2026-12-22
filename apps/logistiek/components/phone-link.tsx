/**
 * Telefoonnummer als `tel:`-link. Een chauffeur die onderweg is, wil tikken en
 * bellen, niet overtypen. De spaties en punten uit het ingevoerde nummer gaan
 * uit de href; wat er staat, blijft staan zoals het lid het invulde.
 */
export function PhoneLink({ number }: { number: string }) {
  const dialable = number.replace(/[^\d+]/g, '');
  return (
    <a
      href={`tel:${dialable}`}
      className="whitespace-nowrap font-medium tabular-nums text-vtk-ink underline decoration-vtk-yellow decoration-2 underline-offset-4"
    >
      {number}
    </a>
  );
}
