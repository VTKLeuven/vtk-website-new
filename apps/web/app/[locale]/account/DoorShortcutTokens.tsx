"use client";

import { UNSENT, unsentGuard } from "@/components/ui/unsentGuard";
import { Fragment, useState, useTransition } from "react";
import { Button, Input, Label } from "@vtk/ui";
import {
  createDoorShortcutTokenAction,
  revokeDoorShortcutTokenAction,
} from "@/app/actions/door";
import { DeleteIconButton } from "@/components/ui/DeleteIconButton";
import { IconButton } from "@/components/ui/IconButton";
import { CheckIcon, CopyIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";

export type DoorShortcutTokenView = {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
};

const ENDPOINT = "https://vtk.be/api/door/shortcut/open";

/*
 * Tekst tussen backticks wordt een <code>: dat is wat iemand letterlijk moet
 * intikken of terugvindt op het scherm van de app.
 */
const T = {
  nl: {
    title: "Deur openen vanaf je telefoon",
    intro:
      "Open de deur met één tik of via Siri, vanop een iPhone of een Android-toestel, zonder Tailscale of SSH. Je maakt hier een persoonlijk token aan en zet dat in een snelkoppeling op je telefoon. Een token is 90 dagen geldig, je kan het altijd intrekken, en het werkt enkel zolang je het recht door.remoteOpen hebt.",
    label: "Naam van toestel of snelkoppeling",
    placeholder: "Mijn telefoon",
    create: "Token aanmaken",
    creating: "Aanmaken...",
    invalidLabel: "Geef een naam van maximaal 80 tekens.",
    tooMany: "Je hebt al vijf actieve tokens. Trek er eerst één in.",
    createFailed: "Token aanmaken mislukt.",
    created:
      "Token aangemaakt. Kopieer de headerwaarde nu: na het verlaten van deze pagina wordt ze niet meer getoond.",
    copy: "Headerwaarde kopiëren",
    copied: "Gekopieerd.",
    copyFailed: "Kopiëren mislukt. Selecteer de tekst handmatig.",
    warning: "Deel een snelkoppeling waarin dit token staat nooit met anderen: wie ze heeft, opent de deur op jouw naam.",
    endpointLabel: "Adres",
    copyEndpoint: "Adres kopiëren",
    setupTitle: "Snelkoppeling instellen",
    setupIntro: "Kies je toestel. Je hebt het adres hieronder nodig en de headerwaarde die je na het aanmaken van een token kopieert.",
    ios: {
      summary: "iPhone of iPad (app Opdrachten)",
      steps: [
        "Maak hierboven een token aan en tik op ‘Headerwaarde kopiëren’. Dat kopieert `Bearer `, een spatie en het token.",
        "Open de app Opdrachten (Shortcuts), tik rechtsboven op `+` en geef de opdracht een naam, bv. `Deur VTK`. Die naam zeg je later tegen Siri.",
        "Tik op ‘Voeg taak toe’, zoek ‘URL’ en kies ‘Haal inhoud van URL op’. Tik op het blauwe woord ‘URL’ en plak het adres hierboven.",
        "Tik op het pijltje naast de taak om meer opties te tonen. Zet ‘Methode’ op `POST`.",
        "Tik bij ‘Headers’ op ‘Voeg nieuwe header toe’. Vul bij ‘Sleutel’ `Authorization` in en plak bij ‘Tekst’ de headerwaarde. Controleer dat er `Bearer vtk_door_…` staat, met één spatie na Bearer.",
        "Voeg de taak ‘Haal woordenboekwaarde op’ toe en tik op ‘Sleutel’: vul `error` in. Als woordenboek neemt ze vanzelf de ‘Inhoud van URL’.",
        "Voeg ‘Als’ toe en kies als voorwaarde ‘heeft geen waarde’. Zet onder ‘Als’ een taak ‘Toon melding’ met `Deur open`, en onder ‘Anders’ een tweede ‘Toon melding’ met de variabele ‘Woordenboekwaarde’: dat is de fout (zie hieronder).",
        "Tik op ‘Gereed’ en probeer het met de afspeelknop. Daarna start je de opdracht met ‘Hé Siri, Deur VTK’, vanaf je beginscherm (houd de opdracht ingedrukt › Deel › Zet op beginscherm), als widget, of met Tik op achterkant (Instellingen › Toegankelijkheid › Aanraken).",
      ],
    },
    android: {
      summary: "Android (app HTTP Shortcuts)",
      steps: [
        "Maak hierboven een token aan en tik op ‘Headerwaarde kopiëren’. Dat kopieert `Bearer `, een spatie en het token.",
        "Installeer de gratis app HTTP Shortcuts (open source, van Waboodoo) uit Google Play of F-Droid. De app is in het Engels; de knoppen hieronder heten zo.",
        "Tik rechtsonder op `+`, kies ‘Regular Shortcut’ en geef hem een naam, bv. `Deur VTK`.",
        "Open ‘Basic Request Settings’. Zet ‘Method’ op `POST` en plak bij ‘URL’ het adres hierboven.",
        "Open ‘Request Headers’ en tik op `+`. Vul bij ‘Header’ `Authorization` in en plak bij ‘Value’ de headerwaarde. Controleer dat er `Bearer vtk_door_…` staat, met één spatie na Bearer.",
        "Open ‘Response Handling’ en kies bij een geslaagde aanvraag om het antwoord als toast te tonen. `{\"ok\":true}` betekent dat de deur opengaat. Lukt het niet, dan toont de app de HTTP-code en het antwoord met de fout (zie hieronder).",
        "Bewaar met het vinkje rechtsboven en tik op de snelkoppeling om ze te proberen. Op je beginscherm zet je ze door ze ingedrukt te houden › ‘Place on Home Screen’, of met de widget van HTTP Shortcuts.",
      ],
    },
    errorsTitle: "Als het niet lukt",
    errors: [
      ["unauthorized", "Het token klopt niet, is ingetrokken of is vervallen (na 90 dagen). Controleer de header, of maak een nieuw token aan en zet dat in de snelkoppeling."],
      ["forbidden", "Het token is geldig, maar je hebt het recht door.remoteOpen niet (meer)."],
      ["rate_limited", "Je tikte twee keer binnen 5 seconden. Wacht even en probeer opnieuw."],
      ["unreachable, pi_error, not_configured", "De site bereikt de deur zelf niet. Probeer het straks opnieuw en meld het aan IT als het blijft."],
    ],
    active: "Actieve tokens",
    none: "Nog geen actieve tokens.",
    createdAt: "Aangemaakt",
    expiresAt: "Vervalt",
    lastUsed: "Laatst gebruikt",
    never: "Nog nooit",
    revoke: "Intrekken",
    revokeTitle: "Token intrekken?",
    revokeDescription:
      "De snelkoppeling met dit token opent de deur daarna niet meer. Je andere tokens blijven werken.",
    revokeConfirm: "Intrekken",
    cancel: "Annuleren",
    revoked: "Token ingetrokken.",
  },
  en: {
    title: "Open the door from your phone",
    intro:
      "Open the door with one tap or through Siri, from an iPhone or an Android device, without Tailscale or SSH. You create a personal token here and put it in a shortcut on your phone. A token is valid for 90 days, you can revoke it at any time, and it only works while you have the door.remoteOpen permission.",
    label: "Device or shortcut name",
    placeholder: "My phone",
    create: "Create token",
    creating: "Creating...",
    invalidLabel: "Enter a name of at most 80 characters.",
    tooMany: "You already have five active tokens. Revoke one first.",
    createFailed: "Could not create the token.",
    created:
      "Token created. Copy the header value now: once you leave this page it will not be shown again.",
    copy: "Copy header value",
    copied: "Copied.",
    copyFailed: "Copy failed. Select the text manually.",
    warning: "Never share a shortcut that contains this token: whoever has it opens the door in your name.",
    endpointLabel: "Address",
    copyEndpoint: "Copy address",
    setupTitle: "Set up the shortcut",
    setupIntro: "Pick your device. You need the address below and the header value you copy after creating a token.",
    ios: {
      summary: "iPhone or iPad (Shortcuts app)",
      steps: [
        "Create a token above and tap ‘Copy header value’. That copies `Bearer `, a space and the token.",
        "Open the Shortcuts app, tap `+` in the top right and name the shortcut, e.g. `VTK door`. That name is what you say to Siri later.",
        "Tap ‘Add Action’, search for ‘URL’ and pick ‘Get Contents of URL’. Tap the blue word ‘URL’ and paste the address above.",
        "Tap the arrow next to the action to show more options. Set ‘Method’ to `POST`.",
        "Under ‘Headers’, tap ‘Add new header’. Enter `Authorization` as ‘Key’ and paste the header value as ‘Text’. Check that it reads `Bearer vtk_door_…`, with one space after Bearer.",
        "Add the action ‘Get Dictionary Value’ and tap ‘Key’: enter `error`. It takes the ‘Contents of URL’ as its dictionary on its own.",
        "Add ‘If’ and choose the condition ‘does not have any value’. Under ‘If’, add ‘Show Notification’ with `Door open`, and under ‘Otherwise’ a second ‘Show Notification’ with the ‘Dictionary Value’ variable: that is the error (see below).",
        "Tap ‘Done’ and try it with the play button. From then on, start it with ‘Hey Siri, VTK door’, from your home screen (long-press the shortcut › Share › Add to Home Screen), as a widget, or with Back Tap (Settings › Accessibility › Touch).",
      ],
    },
    android: {
      summary: "Android (HTTP Shortcuts app)",
      steps: [
        "Create a token above and tap ‘Copy header value’. That copies `Bearer `, a space and the token.",
        "Install the free HTTP Shortcuts app (open source, by Waboodoo) from Google Play or F-Droid.",
        "Tap `+` in the bottom right, pick ‘Regular Shortcut’ and name it, e.g. `VTK door`.",
        "Open ‘Basic Request Settings’. Set ‘Method’ to `POST` and paste the address above as ‘URL’.",
        "Open ‘Request Headers’ and tap `+`. Enter `Authorization` as ‘Header’ and paste the header value as ‘Value’. Check that it reads `Bearer vtk_door_…`, with one space after Bearer.",
        "Open ‘Response Handling’ and choose to show the response as a toast on success. `{\"ok\":true}` means the door is opening. If it fails, the app shows the HTTP code and the response with the error (see below).",
        "Save with the check mark in the top right and tap the shortcut to try it. To put it on your home screen, long-press it › ‘Place on Home Screen’, or use the HTTP Shortcuts widget.",
      ],
    },
    errorsTitle: "If it does not work",
    errors: [
      ["unauthorized", "The token is wrong, revoked or expired (after 90 days). Check the header, or create a new token and put that in the shortcut."],
      ["forbidden", "The token is valid, but you do not have the door.remoteOpen permission (anymore)."],
      ["rate_limited", "You tapped twice within 5 seconds. Wait a moment and try again."],
      ["unreachable, pi_error, not_configured", "The site cannot reach the door itself. Try again later and tell IT if it keeps happening."],
    ],
    active: "Active tokens",
    none: "No active tokens yet.",
    createdAt: "Created",
    expiresAt: "Expires",
    lastUsed: "Last used",
    never: "Never",
    revoke: "Revoke",
    revokeTitle: "Revoke token?",
    revokeDescription:
      "The shortcut with this token will no longer open the door. Your other tokens keep working.",
    revokeConfirm: "Revoke",
    cancel: "Cancel",
    revoked: "Token revoked.",
  },
} as const;

function withCode(text: string) {
  return text.split("`").map((part, i) =>
    i % 2 === 1 ? (
      <code key={i} className="rounded bg-white px-1 py-0.5 text-[0.85em] text-vtk-ink">
        {part}
      </code>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function DoorShortcutTokens({
  locale,
  tokens,
}: {
  locale: "nl" | "en";
  tokens: DoorShortcutTokenView[];
}) {
  const t = T[locale];
  const [label, setLabel] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [endpointCopied, setEndpointCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const showToast = useToast();

  const headerValue = createdToken ? `Bearer ${createdToken}` : null;

  function createToken() {
    const form = new FormData();
    form.set("label", label);
    startTransition(async () => {
      try {
        const result = await unsentGuard.run(() => createDoorShortcutTokenAction(form));
        if (result === UNSENT) return;
        if (!result.ok) {
          const message = result.error === "invalid_label" ? t.invalidLabel : t.tooMany;
          showToast({ message, variant: "error", duration: 0 });
          return;
        }
        setCreatedToken(result.token);
        setLabel("");
        showToast({ message: t.created, variant: "success", duration: 0 });
      } catch {
        showToast({ message: t.createFailed, variant: "error", duration: 0 });
      }
    });
  }

  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      showToast({ message: t.copied, variant: "success" });
      return true;
    } catch {
      showToast({ message: t.copyFailed, variant: "error", duration: 0 });
      return false;
    }
  }

  async function copyEndpoint() {
    if (await copy(ENDPOINT)) {
      setEndpointCopied(true);
      setTimeout(() => setEndpointCopied(false), 2000);
    }
  }

  const platforms = [t.ios, t.android];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-vtk-ink">{t.title}</h2>
        <p className="mt-2 text-sm leading-6 text-[#5c667f]">{t.intro}</p>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          createToken();
        }}
      >
        <div className="min-w-[220px] flex-1">
          <Label htmlFor="door-shortcut-label">{t.label}</Label>
          <Input
            id="door-shortcut-label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder={t.placeholder}
            maxLength={80}
            autoComplete="off"
            required
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? t.creating : t.create}
        </Button>
      </form>

      {headerValue ? (
        <div className="space-y-3 rounded-xl border border-yellow-300 bg-yellow-50 p-4">
          <p className="text-sm font-medium text-yellow-950">{t.created}</p>
          <code className="block break-all rounded-lg bg-white p-3 text-xs text-vtk-ink">
            {headerValue}
          </code>
          <Button type="button" variant="secondary" size="sm" onClick={() => copy(headerValue)}>
            <span className="mr-2"><CopyIcon /></span>
            {t.copy}
          </Button>
          <p className="text-xs font-medium text-red-800">{t.warning}</p>
        </div>
      ) : null}

      <div className="rounded-xl border border-vtk-blue/12 bg-vtk-blue-soft/30 p-4">
        <h3 className="text-sm font-semibold text-vtk-ink">{t.setupTitle}</h3>
        <p className="mt-1 text-sm text-[#5c667f]">{t.setupIntro}</p>

        <div className="mt-3 flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5c667f]">
            {t.endpointLabel}
          </span>
          <code className="min-w-0 flex-1 break-all rounded-lg bg-white px-2 py-1.5 text-xs text-vtk-ink">
            {ENDPOINT}
          </code>
          <IconButton label={t.copyEndpoint} onClick={copyEndpoint}>
            {endpointCopied ? <CheckIcon /> : <CopyIcon />}
          </IconButton>
        </div>

        <div className="mt-3 space-y-2">
          {platforms.map((platform) => (
            <details
              key={platform.summary}
              className="rounded-lg border border-vtk-blue/12 bg-white/60"
            >
              <summary className="cursor-pointer select-none px-3 py-2.5 text-sm font-semibold text-vtk-ink">
                {platform.summary}
              </summary>
              <ol className="list-decimal space-y-2 px-3 pb-3 pl-8 text-sm leading-6 text-[#34405e]">
                {platform.steps.map((step) => (
                  <li key={step}>{withCode(step)}</li>
                ))}
              </ol>
            </details>
          ))}
        </div>

        <h4 className="mt-4 text-sm font-semibold text-vtk-ink">{t.errorsTitle}</h4>
        <dl className="mt-2 space-y-2 text-sm text-[#34405e]">
          {t.errors.map(([code, meaning]) => (
            <div key={code} className="sm:grid sm:grid-cols-[12rem_1fr] sm:gap-3">
              <dt>
                <code className="rounded bg-white px-1 py-0.5 text-[0.85em] text-vtk-ink">{code}</code>
              </dt>
              <dd className="mt-0.5 sm:mt-0">{meaning}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-vtk-ink">{t.active}</h3>
        {tokens.length === 0 ? (
          <p className="mt-2 text-sm text-[#5c667f]">{t.none}</p>
        ) : (
          <ul className="mt-2 divide-y divide-vtk-blue/10">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-vtk-ink">{token.label}</div>
                  <div className="mt-1 text-xs text-[#5c667f]">
                    {t.createdAt}: {token.createdAt} · {t.expiresAt}: {token.expiresAt} · {t.lastUsed}: {token.lastUsedAt ?? t.never}
                  </div>
                </div>
                <DeleteIconButton
                  action={revokeDoorShortcutTokenAction}
                  fields={{ id: token.id }}
                  label={t.revoke}
                  srLabel={`${t.revoke}: ${token.label}`}
                  title={t.revokeTitle}
                  description={t.revokeDescription}
                  confirmLabel={t.revokeConfirm}
                  cancelLabel={t.cancel}
                  successMessage={t.revoked}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
