import { prisma } from "@vtk/db";
import { Card } from "@vtk/ui";
import Link from "@/components/ui/Link";
import { ConfirmIconButton } from "@/components/ui/DeleteIconButton";
import { LinkOffIcon } from "@/components/ui/icons";
import { revokeCounterDeviceAction } from "@/app/actions/theokot-counter";

/**
 * De pc's die als afhaalbalie gekoppeld zijn, met de knop om er één te
 * ontkoppelen. Koppelen zelf gebeurt op de pc (`/theokot/balie/koppelen`): de
 * koppeling is een cookie in die browser, die zet je niet van op afstand.
 */
export async function CounterDevicesCard({ nl }: { nl: boolean }) {
  const devices = await prisma.theokotCounterDevice.findMany({
    where: { revokedAt: null },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      label: true,
      createdAt: true,
      lastSeenAt: true,
      createdBy: { select: { name: true } },
    },
  });
  const when = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    timeZone: "Europe/Brussels",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const pairHref = `${nl ? "" : "/en"}/theokot/balie/koppelen`;

  return (
    <Card className="p-5" id="balie-pc">
      <h2 className="mb-1 text-lg font-semibold">{nl ? "Balie-pc's" : "Counter PCs"}</h2>
      <p className="mb-4 max-w-prose text-sm text-vtk-muted">
        {nl ? (
          <>
            Een gekoppelde pc opent de afhaalbalie, het overzicht per dag en de lijst bestelde broodjes zonder dat
            iemand ingelogd is, en verder niets. Koppelen doe je op de pc zelf: open daar{" "}
            <Link href={pairHref} className="font-medium text-vtk-ink underline underline-offset-2">
              vtk.be/theokot/balie/koppelen
            </Link>{" "}
            en log in met je eigen account; dat wordt meteen weer uitgelogd.
          </>
        ) : (
          <>
            A linked PC opens the pickup counter, the daily overview and the ordered sandwiches list without anyone
            logged in, and nothing else. Link it on the PC itself: open{" "}
            <Link href={pairHref} className="font-medium text-vtk-ink underline underline-offset-2">
              vtk.be/en/theokot/balie/koppelen
            </Link>{" "}
            there and log in with your own account; it is logged out again straight away.
          </>
        )}
      </p>

      {devices.length === 0 ? (
        <p className="text-sm text-vtk-muted">{nl ? "Er is nog geen pc gekoppeld." : "No PC is linked yet."}</p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-vtk-navy/10 text-left text-xs uppercase tracking-wide text-vtk-muted">
                <th className="py-2 pr-4 font-semibold">{nl ? "Naam" : "Name"}</th>
                <th className="py-2 pr-4 font-semibold">{nl ? "Gekoppeld" : "Linked"}</th>
                <th className="py-2 pr-4 font-semibold">{nl ? "Laatst gebruikt" : "Last used"}</th>
                <th className="py-2 text-right font-semibold">
                  <span className="sr-only">{nl ? "Acties" : "Actions"}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device) => (
                <tr key={device.id} className="border-b border-vtk-navy/10 last:border-0">
                  <td className="py-2 pr-4 font-medium text-vtk-ink">{device.label}</td>
                  <td className="py-2 pr-4 text-vtk-muted">
                    {when.format(device.createdAt)}
                    {device.createdBy ? ` · ${device.createdBy.name}` : ""}
                  </td>
                  <td className="py-2 pr-4 text-vtk-muted">
                    {device.lastSeenAt ? when.format(device.lastSeenAt) : nl ? "Nog niet" : "Not yet"}
                  </td>
                  <td className="py-2 text-right">
                    <ConfirmIconButton
                      icon={<LinkOffIcon />}
                      tone="danger"
                      label={nl ? "Ontkoppelen" : "Unlink"}
                      srLabel={nl ? `Ontkoppelen: ${device.label}` : `Unlink: ${device.label}`}
                      action={revokeCounterDeviceAction}
                      fields={{ id: device.id }}
                      title={nl ? `${device.label} ontkoppelen?` : `Unlink ${device.label}?`}
                      description={
                        nl
                          ? "Deze pc opent de afhaalbalie dan niet meer: wie er staat, krijgt de vraag om in te loggen. Wat de pc al registreerde (afhalingen, bonnetjes), blijft op haar naam staan. Om ze opnieuw te gebruiken, koppel je ze op de pc zelf opnieuw."
                          : "This PC will no longer open the pickup counter: whoever stands there is asked to log in. What the PC already recorded (pickups, vouchers) stays under its name. To use it again, link it again on the PC itself."
                      }
                      confirmLabel={nl ? "Ontkoppelen" : "Unlink"}
                      cancelLabel={nl ? "Annuleren" : "Cancel"}
                      successMessage={nl ? "Pc ontkoppeld." : "PC unlinked."}
                      errorMessages={{
                        NOT_FOUND: nl ? "Deze pc bestaat niet meer." : "This PC no longer exists.",
                        ALREADY_REVOKED: nl ? "Deze pc was al ontkoppeld." : "This PC was already unlinked.",
                      }}
                      errorFallback={nl ? "Ontkoppelen mislukt." : "Unlinking failed."}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
