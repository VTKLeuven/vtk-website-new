import { prisma } from '@vtk/db';
import { sendMail, smtpConfigured } from '@/lib/email';
import { preferredEmail } from '@/lib/brevo/contacts';
import { sendShiftReminderPush } from '@/lib/app-api/notifications';
import { earnedShiftReward } from '@/lib/shift/rewards';
import { praesidiumYears } from '@/lib/shift/voucherEligibility';
import { shiftRides } from '@/lib/shift/driver';
import type { ShiftRide } from '@/lib/shift';

/**
 * Herinneringen voor een shift.
 *
 * Twee momenten: een dag vooraf, en twee uur vooraf. Het eerste valt samen met
 * `UNREGISTER_LOCK_MS` uit `lib/shift.ts`, het moment waarop je jezelf niet meer
 * kan uitschrijven; die mail zegt dat er dus meteen bij. Het tweede is de
 * vangnetmail voor wie het toch vergeten was.
 *
 * Beide zijn per lid uitzetbaar in het profiel. Het is transactionele post (je
 * hebt je zelf ingeschreven), dus geen `mailCategories`-check: die array is voor
 * opt-in nieuwsbrieven.
 */

export type ReminderLead = {
  key: 'dayBefore' | 'soon';
  /** Hoe lang voor de start de mail vertrekt. */
  ms: number;
};

export type ReminderLeadKey = ReminderLead['key'];

export const REMINDER_LEADS: readonly ReminderLead[] = [
  { key: 'dayBefore', ms: 24 * 60 * 60 * 1000 },
  { key: 'soon', ms: 2 * 60 * 60 * 1000 },
];

/**
 * Welke herinneringen voor deze shift al niet meer zinvol zijn.
 *
 * Wie zich drie uur voor de start inschrijft, hoort geen mail te krijgen die
 * begint met "morgen sta je ingepland". Bij het inschrijven markeren we die
 * vensters daarom meteen als afgehandeld, zodat de eerstvolgende run ze
 * overslaat in plaats van er alsnog eentje uit te sturen.
 */
export function passedLeads(startTime: Date, now: Date): ReminderLead['key'][] {
  const untilStart = startTime.getTime() - now.getTime();
  return REMINDER_LEADS.filter((lead) => untilStart <= lead.ms).map((lead) => lead.key);
}

/** De markeringen die bij `passedLeads` horen, klaar voor een Prisma-create. */
export function handledLeadFields(
  startTime: Date,
  now: Date,
): { reminderDayBeforeAt?: Date; reminderSoonAt?: Date } {
  const passed = passedLeads(startTime, now);
  return {
    ...(passed.includes('dayBefore') ? { reminderDayBeforeAt: now } : {}),
    ...(passed.includes('soon') ? { reminderSoonAt: now } : {}),
  };
}

const dateTimeFormat = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

const dateTimeFormatEn = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Brussels',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

const timeFormat = new Intl.DateTimeFormat('nl-BE', {
  timeZone: 'Europe/Brussels',
  hour: '2-digit',
  minute: '2-digit',
});

import {
  MAIL_COLOR,
  MAIL_FONT,
  escapeHtml,
  mailButton,
  mailContentRow,
  mailDateStub,
  mailDocument,
  mailFooterRow,
  mailHeaderRow,
  mailHeading,
  mailNoticeBox,
  mailParagraph,
  mailPill,
} from '@/lib/mailDesign';

export type ReminderShift = {
  name: string;
  startTime: Date;
  endTime: Date;
  location: string;
  reward: number;
  /**
   * Bij een bijrijdshift: wie er rijdt en op welk nummer (`lib/shift/driver.ts`).
   * Weggelaten of null = geen bijrijdshift, en dan zegt de mail er niets over.
   */
  ride?: ShiftRide | null;
};

/**
 * De zin over de chauffeur, of null bij een gewone shift. Eén keer opgebouwd
 * voor de tekst- en de html-versie, zodat ze niet uit elkaar lopen.
 */
function rideSentence(ride: ShiftRide | null | undefined, nl: boolean): string | null {
  if (!ride) return null;
  const driver = ride.driver;
  if (!driver) {
    return nl
      ? 'Wie er rijdt, is nog niet gekend. Je vindt het op vtk.be/shift zodra Logistiek iemand op de rit zet.'
      : 'The driver is not known yet. You will find it on vtk.be/shift as soon as Logistiek assigns someone.';
  }
  if (!driver.phone) {
    return nl ? `Je rijdt mee met ${driver.name}.` : `You ride along with ${driver.name}.`;
  }
  return nl
    ? `Je rijdt mee met ${driver.name}, bereikbaar op ${driver.phone}.`
    : `You ride along with ${driver.name}, reachable at ${driver.phone}.`;
}

/**
 * De mail zelf. Puur, zodat de tekst getest kan worden zonder database of
 * mailserver.
 */
export function shiftReminderMail(
  lead: ReminderLead['key'],
  user: { name: string; locale: 'NL' | 'EN' },
  shift: ReminderShift,
): { subject: string; text: string; html: string } {
  const nl = user.locale !== 'EN';
  const when = (nl ? dateTimeFormat : dateTimeFormatEn).format(shift.startTime);
  const until = timeFormat.format(shift.endTime);
  const ride = rideSentence(shift.ride, nl);

  const subject = nl
    ? lead === 'dayBefore'
      ? `Morgen: ${shift.name}`
      : `Straks: ${shift.name}`
    : lead === 'dayBefore'
      ? `Tomorrow: ${shift.name}`
      : `Coming up: ${shift.name}`;

  const lines = nl
    ? [
        `Dag ${user.name},`,
        '',
        lead === 'dayBefore'
          ? 'Morgen sta je ingepland voor een shift.'
          : 'Straks sta je ingepland voor een shift.',
        '',
        `${shift.name}`,
        `${when} tot ${until}`,
        `Waar: ${shift.location}`,
        ...(ride ? [ride] : []),
        ...(shift.reward > 0
          ? [`Je verdient er ${shift.reward} ${shift.reward === 1 ? 'bonnetje' : 'bonnetjes'} mee.`]
          : []),
        '',
        lead === 'dayBefore'
          ? 'Uitschrijven kan vanaf nu niet meer via de site. Kan je toch niet, laat het dan zo snel mogelijk weten aan de verantwoordelijke.'
          : 'Kan je toch niet komen, laat het dan meteen weten aan de verantwoordelijke.',
        '',
        'Tot dan,',
        'VTK',
      ]
    : [
        `Hi ${user.name},`,
        '',
        lead === 'dayBefore'
          ? 'You are scheduled for a shift tomorrow.'
          : 'Your shift starts soon.',
        '',
        `${shift.name}`,
        `${when} until ${until}`,
        `Where: ${shift.location}`,
        ...(ride ? [ride] : []),
        ...(shift.reward > 0
          ? [`It earns you ${shift.reward} ${shift.reward === 1 ? 'token' : 'tokens'}.`]
          : []),
        '',
        lead === 'dayBefore'
          ? 'You can no longer unregister through the website. If you really cannot make it, tell the person in charge as soon as possible.'
          : 'If you cannot make it after all, tell the person in charge right away.',
        '',
        'See you there,',
        'VTK',
      ];

  const headingText =
    lead === 'dayBefore'
      ? nl
        ? 'Morgen sta je ingepland'
        : 'Scheduled for tomorrow'
      : nl
        ? 'Straks sta je ingepland'
        : 'Your shift starts soon';

  const noticeText =
    lead === 'dayBefore'
      ? nl
        ? 'Uitschrijven kan vanaf nu niet meer via de site. Kan je toch niet, laat het dan zo snel mogelijk weten aan de verantwoordelijke.'
        : 'You can no longer unregister through the website. If you really cannot make it, tell the person in charge as soon as possible.'
      : nl
        ? 'Kan je toch niet komen, laat het dan meteen weten aan de verantwoordelijke.'
        : 'If you cannot make it after all, tell the person in charge right away.';

  const rewardLabel =
    shift.reward > 0
      ? nl
        ? shift.reward === 1
          ? '1 bonnetje'
          : `${shift.reward} bonnetjes`
        : shift.reward === 1
          ? '1 token'
          : `${shift.reward} tokens`
      : null;

  const card = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border:1px solid ${MAIL_COLOR.line};border-radius:18px;overflow:hidden"><tr>${mailDateStub(
    { date: shift.startTime, locale: nl ? 'nl' : 'en' },
  )}<td valign="middle" style="padding:18px 20px;font-family:${MAIL_FONT}"><div style="font-size:12px;font-weight:600;color:${MAIL_COLOR.muted}">${nl ? 'Shift' : 'Shift'}</div><div style="margin:4px 0 6px;font-size:18px;font-weight:650;letter-spacing:-.02em;color:${MAIL_COLOR.ink}">${escapeHtml(
    shift.name,
  )}</div><div style="font-size:13px;line-height:1.5;color:${MAIL_COLOR.body}"><strong>${escapeHtml(
    when,
  )}</strong> ${nl ? 'tot' : 'until'} <strong>${escapeHtml(until)}</strong><br>${
    nl ? 'Locatie:' : 'Location:'
  } ${escapeHtml(shift.location)}${driverHtml(shift.ride, nl)}</div>${
    rewardLabel ? `<div style="margin-top:10px">${mailPill(rewardLabel, 'yellow')}</div>` : ''
  }</td></tr></table>`;

  const html = mailDocument({
    lang: nl ? 'nl' : 'en',
    title: subject,
    rows: `${mailHeaderRow({ kicker: 'VTK Shiften' })}${mailContentRow(
      `${mailHeading(headingText)}${mailParagraph(
        nl ? `Dag ${user.name},` : `Hi ${user.name},`,
      )}${mailParagraph(
        lead === 'dayBefore'
          ? nl
            ? 'Morgen sta je ingepland voor een shift bij VTK:'
            : 'You are scheduled for a shift with VTK tomorrow:'
          : nl
            ? 'Straks begint je shift bij VTK:'
            : 'Your VTK shift starts soon:',
      )}${card}${ride && !shift.ride?.driver ? mailParagraph(ride) : ''}${mailNoticeBox(noticeText, nl ? 'Aandachtspunt' : 'Important')}<div style="margin-top:22px">${mailButton(
        'https://vtk.be/shift',
        nl ? 'Bekijk je shiften' : 'View your shifts',
      )}</div>`,
    )}${mailFooterRow(
      nl
        ? 'Je krijgt deze herinnering omdat je ingeschreven bent voor deze shift. Herinneringen beheer je in je profiel op vtk.be.'
        : 'You received this reminder because you signed up for this shift. Manage reminders in your profile on vtk.be.',
    )}`,
  });

  return { subject, text: lines.join('\n'), html };
}

/**
 * De chauffeur in de kaart van de mail, onder de locatie: naam en een belbare
 * link. Zonder chauffeur staat de uitleg als alinea onder de kaart, want "nog niet
 * gekend" is geen feit maar een zin.
 */
function driverHtml(ride: ShiftRide | null | undefined, nl: boolean): string {
  const driver = ride?.driver;
  if (!driver) return '';
  const phone = driver.phone
    ? `, <a href="tel:${escapeHtml(driver.phone.replace(/[^\d+]/g, ''))}" style="color:${MAIL_COLOR.ink};font-weight:600">${escapeHtml(driver.phone)}</a>`
    : '';
  return `<br>${nl ? 'Chauffeur:' : 'Driver:'} ${escapeHtml(driver.name)}${phone}`;
}

const FROM = 'VTK Shiften <shiften@vtk.be>';

type Candidate = {
  shiftId: string;
  userId: string;
  shift: ReminderShift;
  user: { name: string; locale: 'NL' | 'EN'; email: string; personalEmail: string | null; emailPreference: 'UNIVERSITY' | 'PERSONAL' };
};

/**
 * Vanaf wanneer een venster meetelt. De ondergrens van de dag-vooraf-mail is de
 * bovengrens van de tweede: een bericht dat met "morgen" begint mag nooit
 * vertrekken voor een shift die over anderhalf uur start. Het inschrijven
 * markeert die vensters al als afgehandeld, maar dit is de tweede grendel, voor
 * het geval een deelnemer langs een andere weg in de tabel belandt.
 */
export function windowFor(lead: ReminderLead, now: Date): { after: Date; until: Date } {
  const soon = REMINDER_LEADS.find((other) => other.key === 'soon')!;
  return {
    after: lead.key === 'dayBefore' ? new Date(now.getTime() + soon.ms) : now,
    until: new Date(now.getTime() + lead.ms),
  };
}

async function candidatesFor(lead: ReminderLead, now: Date): Promise<Candidate[]> {
  const { after, until } = windowFor(lead, now);
  const rows = await prisma.shiftParticipant.findMany({
    where: {
      ...(lead.key === 'dayBefore' ? { reminderDayBeforeAt: null } : { reminderSoonAt: null }),
      // Nog niet begonnen: een herinnering voor iets dat al bezig is, is spam.
      shift: { startTime: { gt: after, lte: until } },
      user: {
        // Uitgeschreven accounts zijn geanonimiseerd; daar mag niets meer naartoe.
        deletedAt: null,
        ...(lead.key === 'dayBefore'
          ? { shiftReminderDayBefore: true }
          : { shiftReminderSoon: true }),
      },
    },
    select: {
      shiftId: true,
      userId: true,
      shift: {
        select: {
          name: true,
          startTime: true,
          endTime: true,
          location: true,
          reward: true,
          transportBookingId: true,
        },
      },
      user: {
        select: {
          name: true,
          locale: true,
          email: true,
          personalEmail: true,
          emailPreference: true,
        },
      },
    },
  });
  // "Je verdient er 2 bonnetjes mee" is onwaar voor wie in het werkingsjaar van
  // de shift in het praesidium zit (`earnedShiftReward`): dan zegt de mail niets
  // over bonnetjes.
  const praesidium = await praesidiumYears(rows.map((row) => row.userId));
  // Bij een bijrijdshift wie er rijdt, op het moment dat de mail vertrekt: zette
  // Logistiek intussen iemand anders op de rit, dan staat die erin.
  const rides = await shiftRides(rows.map((row) => row.shift.transportBookingId));
  return rows.map(({ shift: { transportBookingId, ...shift }, ...row }) => ({
    ...row,
    shift: {
      ...shift,
      reward: earnedShiftReward({ userId: row.userId, ...shift }, praesidium),
      ride: transportBookingId ? (rides.get(transportBookingId) ?? null) : null,
    },
  })) as Candidate[];
}

export type ReminderRun = {
  sent: number;
  failed: number;
  /** Gezet wanneer er niets geprobeerd is, met de reden erbij. */
  skipped?: 'geen-smtp';
};

/**
 * Verstuurt alle herinneringen die nu aan de beurt zijn.
 *
 * Eerst claimen, dan mailen: de markering gaat om in een voorwaardelijke
 * `updateMany`, en enkel wie die update wint, verstuurt. Bij twijfel liever geen
 * mail dan twee, dus een mislukte verzending zet de markering niet terug. Zelfde
 * afweging als bij de no-show-mails in `theokot-server.ts`.
 *
 * Zonder mailserver doet dit in productie niets. `sendMail` logt dan naar de
 * console en meldt "gelukt", en omdat wij de markering al gezet hebben zouden
 * alle herinneringen als verstuurd afgevinkt worden zonder dat er ooit iets
 * aankwam; niemand zou dat merken. Lokaal blijft loggen wel de bedoeling, dus de
 * grens ligt bij `NODE_ENV`, net zoals de ticketmailer die enkel in productie
 * gooit.
 */
export async function processDueShiftReminders(now: Date = new Date()): Promise<ReminderRun> {
  if (!smtpConfigured() && process.env.NODE_ENV === 'production') {
    return { sent: 0, failed: 0, skipped: 'geen-smtp' };
  }

  let sent = 0;
  let failed = 0;

  for (const lead of REMINDER_LEADS) {
    const candidates = await candidatesFor(lead, now);

    for (const candidate of candidates) {
      const { count } = await prisma.shiftParticipant.updateMany({
        where: {
          shiftId: candidate.shiftId,
          userId: candidate.userId,
          ...(lead.key === 'dayBefore'
            ? { reminderDayBeforeAt: null }
            : { reminderSoonAt: null }),
        },
        data:
          lead.key === 'dayBefore' ? { reminderDayBeforeAt: now } : { reminderSoonAt: now },
      });
      if (count === 0) continue;

      const mail = shiftReminderMail(lead.key, candidate.user, candidate.shift);
      const ok = await sendMail(
        {
          to: preferredEmail(candidate.user),
          from: FROM,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          messageId: `<shift-reminder-${lead.key}-${candidate.shiftId}-${candidate.userId}@vtk.be>`,
        },
        { source: 'shifts' },
      );
      if (ok) sent += 1;
      else failed += 1;

      // De push gaat binnen dezelfde claim als de mail: "de herinnering voor dit
      // venster is afgehandeld" hoort één ding te betekenen, niet twee die uit
      // elkaar kunnen lopen. Wie de app niet heeft, krijgt enkel de mail.
      //
      // Bewust ná de mail, en met een vangnet errond. De markering is op dit punt
      // al gezet, dus een fout hier mag de mail niet meesleuren; de mail is het
      // kanaal waar iedereen op zit, de push is het extraatje.
      try {
        await sendShiftReminderPush(candidate.userId, {
          name: candidate.shift.name,
          startsSoon: lead.key === 'soon',
          startTime: candidate.shift.startTime,
        });
      } catch (error) {
        console.error('[shift] pushherinnering mislukt', error);
      }
    }
  }

  return { sent, failed };
}
