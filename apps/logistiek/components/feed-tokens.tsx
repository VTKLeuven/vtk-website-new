'use client';

import { useState, useTransition } from 'react';
import { Button } from '@vtk/ui';
import { InfoTip } from '@vtk/ui/info-tip';
import { createFeedTokenAction, revokeFeedTokenAction } from '@/app/actions/beheer';
import { ActionButton, Field, fieldClass, Meta, Notice, Row, Section, Tile } from '@/components/kit';
import { ConfirmActionButton } from '@/components/ui/confirm-action-button';
import { LogisticsIcon } from '@/components/logistics-icon';
import { useToast } from '@vtk/ui/toast';
import { formatDateTime } from '@/lib/uitleen';
import { UNSENT, unsentGuard } from '@vtk/ui/unsent-guard';

/**
 * Agenda-abonnementen op de transportplanning (A1).
 *
 * De URL is het geheim, dus ze bestaat exact één keer: bij het aanmaken. Daarna
 * staat er enkel nog een sha256 in de databank, en kan niemand ze meer opvragen,
 * ook het team niet. Vandaar de nadruk in het scherm en de kopieerknop met een
 * vinkje erna; wie ze wegklikt, maakt gewoon een nieuw abonnement.
 */

export type FeedTokenRow = {
  id: string;
  label: string;
  scope: 'TEAM' | 'DRIVER';
  createdAt: string;
  lastUsedAt: string | null;
  /** 90 dagen niet opgehaald; de feed antwoordt dan niet meer (`isFeedTokenExpired`). */
  expired: boolean;
};

const SCOPE_LABELS: Record<'nl' | 'en', Record<FeedTokenRow['scope'], string>> = {
  nl: { TEAM: 'De hele planning', DRIVER: 'Enkel mijn ritten' },
  en: { TEAM: 'The whole planning', DRIVER: 'Only my trips' },
};

export function FeedTokens({
  tokens,
  canTeam,
  canDriver,
  locale = 'nl',
}: {
  tokens: FeedTokenRow[];
  /** Mag deze persoon de volledige planning abonneren? Vraagt `logistiek.manage`. */
  canTeam: boolean;
  canDriver: boolean;
  locale?: 'nl' | 'en';
}) {
  const en = locale === 'en';
  const labels = SCOPE_LABELS[locale];
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [label, setLabel] = useState('');
  const [scope, setScope] = useState<FeedTokenRow['scope']>(canTeam ? 'TEAM' : 'DRIVER');
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function create() {
    startTransition(async () => {
      const result = await unsentGuard.run(() => createFeedTokenAction({ label, scope }));
      if (result === UNSENT) return;
      if (result.ok) {
        setFresh(result.url);
        setCopied(false);
        setLabel('');
        showToast({
          message: en ? 'Subscription created. Copy the link now.' : 'Abonnement aangemaakt. Kopieer de link nu.',
          variant: 'success',
        });
      } else {
        showToast({ message: result.error, variant: 'error', duration: 0 });
      }
    });
  }

  async function copy() {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh);
      setCopied(true);
    } catch {
      // Geen klembord (onveilige oorsprong, of geweigerd): de link staat er
      // voluit, dus met de hand selecteren werkt nog.
      showToast({
        message: en ? 'Copying did not work; select the link yourself.' : 'Kopiëren lukte niet; selecteer de link zelf.',
        variant: 'error',
      });
    }
  }

  if (!canTeam && !canDriver) return null;

  return (
    <Section
      title={en ? 'Calendar subscription' : 'Agenda-abonnement'}
      note={
        en
          ? 'Your trips in Google, Apple or Outlook, always up to date.'
          : canTeam
            ? 'De ritten in je eigen agenda (Google, Apple of Outlook), altijd bijgewerkt.'
            : 'Je ritten in je eigen agenda (Google, Apple of Outlook), altijd bijgewerkt.'
      }
      info={
        <InfoTip label={en ? 'What you should know about the link' : 'Wat je over de link moet weten'}>
          {en ? (
            <>
              <p>
                The link is a secret: whoever has it sees the trips with addresses and phone numbers. Do not pass it on;
                make a second subscription instead and revoke it when it is no longer needed.
              </p>
              <p>
                A subscription stops by itself when your permissions end (after 15 July, or when you leave the driver
                list) and when your calendar has not fetched it for 90 days.
              </p>
            </>
          ) : (
            <>
              <p>
                De link is een geheim: wie hem heeft, ziet de ritten met adressen en telefoonnummers. Geef hem dus niet
                door; maak liever een tweede abonnement en trek het in wanneer het niet meer nodig is.
              </p>
              <p>
                Een abonnement stopt vanzelf wanneer je rechten wegvallen (na 15 juli, of uit de chauffeurslijst) en
                wanneer je agenda het 90 dagen niet ophaalde.
              </p>
            </>
          )}
        </InfoTip>
      }
    >
      <div className="grid gap-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) create();
          }}
        >
          <div className="min-w-0 flex-[1_1_200px] sm:max-w-xs">
            <Field label={en ? 'For which device' : 'Waarvoor'}>
              <input
                type="text"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={en ? 'e.g. my phone' : 'bv. mijn gsm'}
                className={fieldClass}
              />
            </Field>
          </div>
          {canTeam && canDriver ? (
            <div className="min-w-0 flex-[1_1_180px] sm:max-w-xs">
              <Field label={en ? 'What is in it' : 'Wat erin staat'}>
                <select
                  value={scope}
                  onChange={(event) => setScope(event.target.value as FeedTokenRow['scope'])}
                  className={fieldClass}
                >
                  <option value="TEAM">{labels.TEAM}</option>
                  <option value="DRIVER">{labels.DRIVER}</option>
                </select>
              </Field>
            </div>
          ) : null}
          <Button type="submit" className="min-h-11" disabled={pending || !label.trim()}>
            {pending ? (en ? 'Creating...' : 'Aanmaken...') : en ? 'Create subscription' : 'Abonnement aanmaken'}
          </Button>
        </form>

        {fresh ? (
          <Notice
            icon="link"
            title={
              en
                ? 'Copy this link now; you cannot retrieve it afterwards.'
                : 'Kopieer deze link nu; hij is hierna niet meer op te vragen.'
            }
            action={
              <span className="flex flex-wrap gap-2">
                <ActionButton size="small" icon={copied ? 'check' : 'copy'} onClick={copy}>
                  {copied ? (en ? 'Copied' : 'Gekopieerd') : en ? 'Copy link' : 'Kopieer link'}
                </ActionButton>
                <ActionButton size="small" variant="light" onClick={() => setFresh(null)}>
                  {en ? 'Done' : 'Klaar'}
                </ActionButton>
              </span>
            }
          >
            <code className="break-all text-xs text-vtk-ink">{fresh}</code>
          </Notice>
        ) : null}

        {/* Rijen zonder eigen paneel: ze staan al in een kaart. */}
        {tokens.length > 0 ? (
          <ul className="-mx-[18px] -mb-3 divide-y divide-vtk-navy/10 border-t border-vtk-navy/10">
            {tokens.map((token) => (
              <Row
                key={token.id}
                lead={<Tile icon="reservation" tone={token.expired ? 'quiet' : undefined} />}
                dim={token.expired}
                title={token.label}
                meta={
                  <>
                    <Meta icon={token.scope === 'TEAM' ? 'planning' : 'driver'}>{labels[token.scope]}</Meta>
                    <Meta icon="plus" label={en ? 'Created' : 'Aangemaakt'}>
                      {formatDateTime(new Date(token.createdAt), locale)}
                    </Meta>
                    {token.expired ? (
                      <Meta icon="alert" tone="danger">
                        {en
                          ? 'Expired: not fetched for 90 days. Create a new one if you still need it.'
                          : 'Verlopen: 90 dagen niet opgehaald. Maak een nieuw als je het nog nodig hebt.'}
                      </Meta>
                    ) : (
                      <Meta icon="download">
                        {token.lastUsedAt
                          ? `${en ? 'last fetched' : 'laatst opgehaald'} ${formatDateTime(new Date(token.lastUsedAt), locale)}`
                          : en
                            ? 'never fetched yet'
                            : 'nog nooit opgehaald'}
                      </Meta>
                    )}
                  </>
                }
                actions={
                  <ConfirmActionButton
                    label={en ? 'Revoke' : 'Intrekken'}
                    srLabel={`${en ? 'Revoke' : 'Intrekken'}: ${token.label}`}
                    confirmLabel={en ? 'Revoke subscription' : 'Abonnement intrekken'}
                    cancelLabel={en ? 'Cancel' : 'Annuleren'}
                    icon={<LogisticsIcon name="trash" className="h-4 w-4" />}
                    action={revokeFeedTokenAction.bind(null, token.id)}
                    successMessage={en ? 'Subscription revoked.' : 'Abonnement ingetrokken.'}
                    destructive
                    dialogTitle={en ? 'Revoke subscription?' : 'Abonnement intrekken?'}
                    dialogDescription={
                      en
                        ? `The calendar behind "${token.label}" gets no more trips; what is already in it stays until that calendar cleans it up. The trips themselves do not change, and you can always create a new subscription.`
                        : `De agenda achter "${token.label}" krijgt geen ritten meer binnen; wat er al in staat, blijft er staan tot die agenda ze zelf opruimt. De ritten zelf veranderen niet, en je kan altijd een nieuw abonnement maken.`
                    }
                  />
                }
              />
            ))}
          </ul>
        ) : null}
      </div>
    </Section>
  );
}
