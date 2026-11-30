import { prisma } from "@vtk/db";
import { Card, Input, Label, Select } from "@vtk/ui";
import { SaveForm } from "@/components/ui/SaveForm";
import { InfoTip } from "@/components/ui/InfoTip";
import { getSumUpConfig, getSumUpConfigSummary } from "@/lib/sumup/config";
import { listReaders, SumUpError, type SumUpReader } from "@/lib/sumup/client";
import {
  assignSumUpReadersAction,
  pairSumUpReaderAction,
  saveSumUpConfigAction,
} from "@/app/actions/theokot-card";

/**
 * SumUp voor de afhaalbalie: de koppeling met het SumUp-account, welke Solo bij
 * welke balie-pc ligt, en een nieuwe Solo koppelen. De sleutels komen nooit
 * terug naar dit scherm; het toont enkel hoe ze eindigen.
 */
export async function SumUpCard({ nl }: { nl: boolean }) {
  const [summary, config, devices] = await Promise.all([
    getSumUpConfigSummary(),
    getSumUpConfig(),
    prisma.theokotCounterDevice.findMany({
      where: { revokedAt: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, label: true, sumupReaderId: true, sumupReaderName: true },
    }),
  ]);

  let readers: SumUpReader[] = [];
  let readersError: string | null = null;
  if (config) {
    try {
      readers = await listReaders(config);
    } catch (error) {
      // Zonder slotpunt: de zin van SumUp staat midden in een zin van ons.
      readersError =
        error instanceof SumUpError
          ? error.message.replace(/[.\s]+$/, "")
          : nl
            ? "SumUp antwoordt niet"
            : "SumUp does not respond";
    }
  }

  const common = {
    savingLabel: nl ? "Bezig met opslaan..." : "Saving...",
    fallbackErrorMessage: nl ? "Opslaan mislukt." : "Saving failed.",
    errorMessages: {
      INVALID_MERCHANT_CODE: nl
        ? "Dat is geen merchant code: enkel letters en cijfers, zoals in het SumUp-dashboard."
        : "That is not a merchant code: letters and digits only, as in the SumUp dashboard.",
      INVALID_API_KEY: nl
        ? "Dat is geen geheime API-sleutel van SumUp: die begint met sup_sk_."
        : "That is not a SumUp secret API key: it starts with sup_sk_.",
      API_KEY_REQUIRED: nl ? "Vul de API-sleutel in." : "Fill in the API key.",
      SUMUP_UNAUTHORIZED: nl
        ? "SumUp weigert deze sleutel voor deze merchant code. Er is niets bewaard."
        : "SumUp rejects this key for this merchant code. Nothing was saved.",
      SUMUP_UNREACHABLE: nl ? "SumUp antwoordt niet. Er is niets bewaard." : "SumUp does not respond. Nothing was saved.",
      NOT_CONFIGURED: nl ? "Stel eerst de koppeling met SumUp in." : "Set up the SumUp connection first.",
      INVALID_PAIRING_CODE: nl
        ? "Een koppelcode heeft 8 of 9 letters en cijfers."
        : "A pairing code has 8 or 9 letters and digits.",
      PAIRING_CODE_UNKNOWN: nl
        ? "SumUp kent die code niet. Is ze verlopen (5 minuten)? Vraag op de SumUp een nieuwe."
        : "SumUp does not know that code. Has it expired (5 minutes)? Ask the SumUp for a new one.",
      UNKNOWN_READER: nl ? "Dat toestel staat niet (meer) bij SumUp." : "That device is not (or no longer) at SumUp.",
    },
  };

  const readerLabel = (reader: SumUpReader) =>
    reader.status === "paired" ? reader.name : `${reader.name} (${reader.status})`;

  return (
    <Card className="p-5" id="sumup">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-lg font-semibold">SumUp</h2>
        <InfoTip label={nl ? "Uitleg over SumUp" : "About SumUp"}>
          <p>
            {nl
              ? "Met een SumUp bij de balie-pc zet de balie wat er voor een bestelling nog te betalen is op de SumUp, en ziet ze of de betaling lukte. Het geld zelf volgt SumUp: de export blijft de bron voor Inkomsten."
              : "With a SumUp at the counter PC, the counter puts what is still due for an order on the SumUp and sees whether the payment went through. SumUp keeps the money itself: its export remains the source for Income."}
          </p>
          <p>
            {nl
              ? "De API-sleutel en de merchant code staan in het SumUp-dashboard bij Developers. De affiliate key maak je in me.sumup.com › Settings › For developers › Affiliate Keys; SumUp vraagt hem voor betalingen op een kaartlezer."
              : "The API key and merchant code are in the SumUp dashboard under Developers. Create the affiliate key at me.sumup.com › Settings › For developers › Affiliate Keys; SumUp asks for it for payments on a card reader."}
          </p>
        </InfoTip>
      </div>
      <p className="mb-4 max-w-prose text-sm text-vtk-muted">
        {nl
          ? "Met deze sleutel kan je op het SumUp-account terugbetalen en alle transacties lezen. Hij verlaat de server nooit en komt hier niet terug in beeld."
          : "This key can refund on the SumUp account and read every transaction. It never leaves the server and is not shown here again."}
      </p>

      <SaveForm
        action={saveSumUpConfigAction}
        className="grid gap-4 sm:grid-cols-2"
        submitLabel={nl ? "Koppeling opslaan" : "Save connection"}
        savedMessage={nl ? "SumUp gekoppeld. De sleutel werkt." : "SumUp connected. The key works."}
        disableAutoTranslate
        {...common}
      >
        <div>
          <Label htmlFor="sumup-merchant">{nl ? "Merchant code" : "Merchant code"}</Label>
          <Input
            id="sumup-merchant"
            name="merchantCode"
            defaultValue={summary.merchantCode}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </div>
        <div>
          <Label htmlFor="sumup-key">{nl ? "API-sleutel" : "API key"}</Label>
          <Input
            id="sumup-key"
            name="apiKey"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            placeholder={
              summary.apiKeyHint
                ? nl
                  ? `Ingesteld (${summary.apiKeyHint}); leeg laten om te houden`
                  : `Set (${summary.apiKeyHint}); leave empty to keep`
                : "sup_sk_…"
            }
          />
        </div>
        <div>
          <Label htmlFor="sumup-affiliate-app">{nl ? "Affiliate app-ID" : "Affiliate app ID"}</Label>
          <Input
            id="sumup-affiliate-app"
            name="affiliateAppId"
            defaultValue={summary.affiliateAppId}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div>
          <Label htmlFor="sumup-affiliate-key">{nl ? "Affiliate key" : "Affiliate key"}</Label>
          <Input
            id="sumup-affiliate-key"
            name="affiliateKey"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            placeholder={
              summary.affiliateKeyHint
                ? nl
                  ? `Ingesteld (${summary.affiliateKeyHint}); leeg laten om te houden`
                  : `Set (${summary.affiliateKeyHint}); leave empty to keep`
                : ""
            }
          />
        </div>
      </SaveForm>

      {config && readersError ? (
        // Zonder de lijst van SumUp valt er niets te kiezen: een keuzelijst zou
        // "Geen SumUp" tonen bij een pc die er wel een heeft.
        <div className="mt-6 space-y-3 border-t border-vtk-navy/10 pt-5">
          <p className="text-sm text-vtk-danger" role="alert">
            {nl
              ? `De toestellen ophalen bij SumUp lukte niet: ${readersError}. Kijk de koppeling hierboven na.`
              : `Fetching the devices from SumUp failed: ${readersError}. Check the connection above.`}
          </p>
          {devices.length > 0 ? (
            <dl className="grid grid-cols-[minmax(0,12rem)_1fr] gap-x-4 gap-y-1 text-sm">
              {devices.map((device) => (
                <div key={device.id} className="contents">
                  <dt className="font-medium text-vtk-ink">{device.label}</dt>
                  <dd className="text-vtk-muted">{device.sumupReaderName ?? (nl ? "Geen SumUp" : "No SumUp")}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      ) : null}

      {config && !readersError ? (
        <div className="mt-6 space-y-6 border-t border-vtk-navy/10 pt-5">
          <section>
            <h3 className="mb-1 text-base font-semibold">{nl ? "SumUp per balie-pc" : "SumUp per counter PC"}</h3>
            {devices.length === 0 ? (
              <p className="text-sm text-vtk-muted">
                {nl
                  ? "Er is nog geen balie-pc gekoppeld. Koppel eerst de pc, dan kies je hier zijn SumUp."
                  : "No counter PC is linked yet. Link the PC first, then pick its SumUp here."}
              </p>
            ) : (
              <SaveForm
                action={assignSumUpReadersAction}
                className="grid gap-4 sm:grid-cols-2"
                submitLabel={nl ? "Opslaan" : "Save"}
                savedMessage={nl ? "Opgeslagen." : "Saved."}
                disableAutoTranslate
                {...common}
              >
                {devices.map((device) => {
                  const known = readers.some((reader) => reader.id === device.sumupReaderId);
                  return (
                    <div key={device.id}>
                      <Label htmlFor={`reader-${device.id}`}>{device.label}</Label>
                      <Select id={`reader-${device.id}`} name={`reader:${device.id}`} defaultValue={device.sumupReaderId ?? ""}>
                        <option value="">{nl ? "Geen SumUp" : "No SumUp"}</option>
                        {readers.map((reader) => (
                          <option key={reader.id} value={reader.id}>
                            {readerLabel(reader)}
                          </option>
                        ))}
                        {device.sumupReaderId && !known ? (
                          <option value={device.sumupReaderId} disabled>
                            {`${device.sumupReaderName ?? device.sumupReaderId} (${nl ? "niet meer bij SumUp" : "no longer at SumUp"})`}
                          </option>
                        ) : null}
                      </Select>
                    </div>
                  );
                })}
              </SaveForm>
            )}
          </section>

          <section>
            <h3 className="mb-1 text-base font-semibold">{nl ? "Nieuwe SumUp koppelen" : "Link a new SumUp"}</h3>
            <p className="mb-3 max-w-prose text-sm text-vtk-muted">
              {nl
                ? "Log uit op de SumUp (Settings › About › Log out), kies Connections › API › Connect en tik de code die hij toont hieronder in. Ze blijft vijf minuten geldig. Een SumUp die al gekoppeld is, staat al in de lijst hierboven."
                : "Log out on the SumUp (Settings › About › Log out), choose Connections › API › Connect and type the code it shows below. It stays valid for five minutes. A SumUp that is already linked is in the list above."}
            </p>
            <SaveForm
              action={pairSumUpReaderAction}
              className="grid gap-4 sm:grid-cols-3"
              submitLabel={nl ? "SumUp koppelen" : "Link SumUp"}
              savedMessage={nl ? "SumUp gekoppeld." : "SumUp linked."}
              disableAutoTranslate
              {...common}
            >
              <div>
                <Label htmlFor="sumup-pairing">{nl ? "Code op de SumUp" : "Code on the SumUp"}</Label>
                <Input
                  id="sumup-pairing"
                  name="pairingCode"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={12}
                  required
                />
              </div>
              <div>
                <Label htmlFor="sumup-reader-name">{nl ? "Naam" : "Name"}</Label>
                <Input id="sumup-reader-name" name="name" defaultValue="SumUp Theokot" maxLength={100} autoComplete="off" />
              </div>
              <div>
                <Label htmlFor="sumup-reader-device">{nl ? "Bij balie-pc" : "At counter PC"}</Label>
                <Select id="sumup-reader-device" name="deviceId" defaultValue={devices.length === 1 ? devices[0].id : ""}>
                  <option value="">{nl ? "Nog geen" : "None yet"}</option>
                  {devices.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.label}
                    </option>
                  ))}
                </Select>
              </div>
            </SaveForm>
          </section>
        </div>
      ) : null}
    </Card>
  );
}
