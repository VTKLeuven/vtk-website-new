import "server-only";

import { takedownMailBody } from "@vtk/gallery";
import {
  reservationDecisionMail,
  reservationRequestSummary,
  teamDigestMail,
  tripCancelledDriverMail,
  tripDecisionMail,
  tripHandoverMail,
  tripRequestSummary,
  type TripMailFacts,
} from "@vtk/mail/logistiek";
import {
  accountVerificationMail,
  managedPasswordSetupMail,
  passwordResetMail,
} from "@/lib/accountMail";
import { interestReminderMail } from "@/lib/calendar/interestReminderMail";
import { signupOpenedMail } from "@/lib/calendar/signupOpenedMail";
import { WEEK_OVERVIEW_SEND_HOUR } from "@/lib/calendar/weekOverview";
import { weekOverviewMail, type WeekOverviewMailEvent } from "@/lib/calendar/weekOverviewMail";
import { contactMailBody } from "@/lib/contactForm";
import type { EmailSource } from "@/lib/email";
import { confirmationMail, notificationMail } from "@/lib/forms/mail";
import {
  meetingReservationInvalidatedMail,
  noShowWarningMail,
  orderCancelledMail,
  orderTakenOverMail,
} from "@/lib/mail";
import { palPlusMomentLines } from "@/lib/palPlus";
import { pianoConfirmationMail } from "@/lib/piano-reservations";
import {
  palPlusCoTutorAnsweredMail,
  palPlusCoTutorInvitationMail,
  palPlusNewRequestNotificationMail,
  palPlusRequestAcceptedMail,
  palPlusRequestClosedMail,
  palPlusRequestPublishedMail,
  palPlusRequestReceivedMail,
  palPlusSessionCancelledMail,
  palPlusSessionChangedMail,
  palPlusSessionForRequestMail,
  palPlusSessionReminderMail,
  palPlusTutorAssignedMail,
  type PalPlusMailSession,
} from "@/lib/palPlusMail";
import { expenseMailDraft } from "@/lib/rekeningen/expenses";
import { cashRegisterAcceptedMail, cashRegisterCountedMail } from "@/lib/kassas/mail";
import { shiftReminderMail } from "@/lib/shift/reminders";
import { shiftReplacedMail } from "@/lib/shift/replace";
import { newLesbezoekNotificationMail } from "@/lib/lesbezoeken-server";
import { newRentalNotificationMail } from "@/lib/theokotVerhuur-server";
import { describeAfwas } from "@/lib/theokotAfwas";
import { afwasClosedMail, afwasNotedMail, afwasPickReminderMail, afwasReminderMail } from "@/lib/theokotAfwasMail";
import {
  attendeeMessageMail,
  orderConfirmationMail,
  ticketCancelledMail,
  ticketChangedMail,
  ticketTransferredMail,
} from "@/lib/ticketing/mail";
import { urenloopDownloadCodeMail, urenloopPairCodeMail } from "@/lib/urenloopAppMail";

/**
 * Elke mail die de site zelf opstelt, met een voorbeeld erbij.
 *
 * **Waarom dit bestaat.** Een mail zie je niet door de site open te doen: ze
 * vertrekt wanneer iemand anders iets doet, soms pas dagen later, en soms enkel
 * op een server met een mailserver erachter. Wie wil weten of een tekst nog
 * klopt, moest dus een bestelling naspelen of in de code lezen. Deze lijst
 * rendert in de plaats daarvan elke mail met verzonnen gegevens; /admin/it/flows
 * toont ze.
 *
 * **Elke rij roept de echte template aan.** Nooit een kopie van de tekst: een
 * voorvertoning die zelf de mail naschrijft, wijkt na de eerste wijziging af en
 * is dan erger dan geen voorvertoning. Staat een tekst nog in de verzendfunctie
 * zelf, dan hoort ze eerst uit elkaar gehaald te worden (een pure functie die
 * `{ subject, text }` teruggeeft) en pas daarna hier.
 *
 * De gegevens hieronder zijn duidelijk verzonnen: geen echte namen, geen echte
 * adressen, en bedragen die niemand voor een echte bestelling aanziet.
 */

export type MailPreview = {
  /** Stabiel, want het staat in de URL (`#mail-<id>`). */
  id: string;
  title: string;
  /** Wanneer ze vertrekt, in één zin. */
  when: string;
  /** Wie ze krijgt. */
  to: string;
  /**
   * Herkomst in het maillogboek (/admin/it/email-logboek). Leeg voor een mail
   * die niet via vtk.be vertrekt, zoals die van de uitleendienst: die verstuurt
   * logistiek.vtk.be zelf, buiten het logboek om.
   */
  source?: EmailSource;
  /** Waar de template staat, voor wie ze wil aanpassen. */
  file: string;
  subject: string;
  text: string;
  /** De opgemaakte HTML-versie van het bericht in de VTK-huisstijl. */
  html?: string;
  /** Bijzonderheden die je aan de mail zelf niet ziet. */
  notes?: string[];
};

export type MailPreviewGroup = {
  id: string;
  title: string;
  description: string;
  mails: MailPreview[];
};

/** Een vast moment, zodat de voorvertoning niet elke seconde verandert. */
const SAMPLE_START = new Date("2026-10-02T18:00:00.000Z");
const SAMPLE_PAID = new Date("2026-09-19T09:00:00.000Z");

export function mailPreviewGroups(): MailPreviewGroup[] {
  return [
    {
      id: "tickets",
      title: "Tickets",
      description: "De post van de ticketverkoop.",
      mails: [ticketOrderPreview(), ticketCancelledPreview(), ticketChangedPreview(), ticketTransferredPreview(), attendeeMessagePreview()],
    },
    {
      id: "kalender",
      title: "Kalender",
      description: "De mails aan wie interesse aanduidde (wanneer de verkoop of de inschrijvingen opengaan, en de dag ervoor) en de weekmail aan de lijst Evenementen.",
      mails: [signupOpenedPreview(), signupOpenedPresalePreview(), interestReminderPreview(), weekOverviewPreview()],
    },
    {
      id: "account",
      title: "Accounts",
      description: "De mails voor het aanmaken, bevestigen en herstellen van accounts.",
      mails: accountPreviews(),
    },
    {
      id: "shiften",
      title: "Shiften",
      description: "Twee herinneringen per shift, elk met een eigen venster, en de mail aan een praesidiumlid dat door een student vervangen werd.",
      mails: shiftPreviews(),
    },
    {
      id: "pal-plus",
      title: "PAL+",
      description:
        "Van aanvraag tot sessie: naar wie indiende, naar de tutors en de ingeschrevenen, en een melding naar VTK Onderwijs. Elke mail behalve de herinnering vertrekt meteen na de actie in het beheer of op /pal-plus.",
      mails: palPlusPreviews(),
    },
    {
      id: "theokot",
      title: "Theokot",
      description: "Broodjes, de verhuur van de zaal, en de afwas die een post na een evenement boekt.",
      mails: [...theokotPreviews(), ...afwasPreviews()],
    },
    {
      id: "piano",
      title: "Piano",
      description: "De bevestiging is meteen het bewijs voor de bewaking van het kasteel.",
      mails: [pianoPreview()],
    },
    {
      id: "kassas",
      title: "Kassa's",
      description: "Naar de post die een kassa aanvroeg.",
      mails: [cashRegisterAcceptedPreview(), cashRegisterCountedPreview()],
    },
    {
      id: "formulieren",
      title: "Formulieren",
      description:
        "De inhoud komt per formulier uit de admin; hieronder staat een ingevuld voorbeeld met de vaste omkadering erbij.",
      mails: formPreviews(),
    },
    {
      id: "meldingen",
      title: "Meldingen aan een VTK-adres",
      description: "Wat er binnenkomt via een formulier op de site.",
      mails: notificationPreviews(),
    },
    {
      id: "24ul",
      title: "24urenloop-app",
      description: "Twee codes, elk voor een andere stap.",
      mails: urenloopPreviews(),
    },
    {
      id: "uitleendienst",
      title: "Uitleendienst",
      description:
        "De mails van logistiek.vtk.be: naar wie aanvroeg wanneer Logistiek beslist, naar een post die een rit krijgt, naar een chauffeur wiens rit geannuleerd werd, en de bundel naar het team. Ze vertrekken vanuit de uitleendienst en staan niet in het maillogboek.",
      mails: uitleendienstPreviews(),
    },
  ];
}

/** Alle mails plat, bv. om er één op id te zoeken. */
export function mailPreviews(): MailPreview[] {
  return mailPreviewGroups().flatMap((group) => group.mails);
}

function ticketOrderPreview(): MailPreview {
  const mail = orderConfirmationMail({
    locale: "nl",
    buyerName: "Wannes",
    buyerEmail: "wannes@voorbeeld.test",
    eventName: "Voorbeeldcantus",
    orderNumber: "VTK-26-VOORBEELD",
    ticketCount: 2,
    orderUrl: "https://vtk.be/tickets/toegang?orderId=voorbeeld#access=voorbeeld",
    contents: { pdf: true, printPdf: true, applePasses: 2, googleLinks: [] },
    event: {
      startsAt: SAMPLE_START,
      timeZone: "Europe/Brussels",
      location: "Theokot, Studentenwijk Arenberg",
      // Zonder poster: de voorvertoning mag geen afbeelding laden die er in een
      // echte mail wel is, maar hier niet bestaat.
      posterUrl: null,
      ownerName: "Activiteiten",
    },
    summary: {
      lines: [{ name: "Ticket lid", quantity: 2, unitPriceCents: 1200, totalCents: 2400 }],
      totalCents: 2400,
      currency: "EUR",
      paidAt: SAMPLE_PAID,
    },
  });
  return {
    id: "ticket-order",
    title: "Bevestiging van een ticketbestelling",
    when: "Zodra een betaling binnen is, via de ticket-outbox (elke minuut).",
    to: "De koper",
    source: "ticketing",
    file: "lib/ticketing/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "De poster van het gekoppelde kalender-event staat er in het echt bovenaan; hier staat ze niet, want de voorvertoning laadt geen bestaande foto.",
      "De pdf met de tickets en de Apple Wallet-passen gaan als bijlage mee; de tekst noemt enkel wat er echt bij zit.",
    ],
  };
}

function ticketCancelledPreview(): MailPreview {
  const mail = ticketCancelledMail({
    locale: "nl",
    buyerName: "Wannes",
    buyerEmail: "wannes@voorbeeld.test",
    attendeeName: "Voorbeeldvriend",
    ticketTypeName: "Voorverkoop",
    eventName: "Voorbeeldcantus",
    orderNumber: "VTK-26-VOORBEELD",
    reason:
      "De voorverkoop is enkel voor jezelf. Dit ticket kocht je voor iemand anders; die kan het vanaf de publieke verkoop zelf kopen.",
    refund: { amountCents: 1200, currency: "EUR" },
    remainingTickets: 1,
    event: {
      startsAt: SAMPLE_START,
      timeZone: "Europe/Brussels",
      location: "Theokot, Studentenwijk Arenberg",
    },
  });
  return {
    id: "ticket-cancelled",
    title: "Een ticket geannuleerd door het beheer",
    when: "Wanneer iemand een deelnemer verwijdert op het tabblad Deelnemers en \"De koper mailen\" aan laat staan, via de ticket-outbox (elke minuut).",
    to: "De koper van de bestelling",
    source: "ticketing",
    file: "lib/ticketing/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "De reden is wat het beheer in de bevestiging intikte, letterlijk.",
      "De regel over het geld staat er enkel wanneer de terugbetaling via Mollie meeging; zonder terugbetaling (of bij Bancontact) zegt de mail niets over geld, en hoort dat in de reden.",
      "Is het ticket van de koper zelf, dan heet het \"je ticket\" in plaats van het ticket van iemand anders. De regel over de andere tickets valt weg wanneer er geen meer over zijn.",
    ],
  };
}

function ticketTransferredPreview(): MailPreview {
  const mail = ticketTransferredMail({
    locale: "nl",
    recipientName: "Fien",
    recipientEmail: "fien@voorbeeld.test",
    fromName: "Wannes",
    ticketTypeName: "Inkom",
    eventName: "Voorbeeldcantus",
    orderNumber: "VTK-26-VOORBEELD",
    ticketUrl: "https://vtk.be/tickets/bestelling/voorbeeld",
    contents: { pdf: true, printPdf: true, applePasses: 1, googleLinks: [] },
    event: {
      startsAt: SAMPLE_START,
      timeZone: "Europe/Brussels",
      location: "Theokot, Studentenwijk Arenberg",
      posterUrl: null,
    },
  });
  return {
    id: "ticket-transferred",
    title: "Een ticket overgedragen naar jouw account",
    when: "Wanneer iemand op de bestelpagina \"Overdragen\" gebruikt met jouw r-nummer, via de ticket-outbox (elke 15 seconden).",
    to: "De nieuwe houder van het ticket (het adres van het account met dat r-nummer)",
    source: "ticketing",
    file: "lib/ticketing/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Enkel het overgedragen ticket zit in bijlage, niet de rest van de bestelling: die blijft bij de koper.",
      "De link heeft geen toegangstoken: de bestelpagina toont het ticket enkel aan wie ingelogd is als de houder.",
      "Bij de overdracht krijgt het ticket een nieuwe code en QR; dat zegt de mail, zodat niemand nog de oude pdf meeneemt.",
      "Over geld zegt de mail niets: dat regelen de twee onderling.",
    ],
  };
}

function ticketChangedPreview(): MailPreview {
  const mail = ticketChangedMail({
    locale: "nl",
    buyerName: "Wannes",
    buyerEmail: "wannes@voorbeeld.test",
    attendeeName: "Wannes",
    fromName: "Inkom",
    toName: "Inkom + bierkaart",
    eventName: "Voorbeeldcantus",
    orderNumber: "VTK-26-VOORBEELD",
    orderUrl: "https://vtk.be/tickets/toegang?orderId=voorbeeld",
    message: "Betaal het verschil van \u20ac5 aan de inkom.",
    event: {
      startsAt: SAMPLE_START,
      timeZone: "Europe/Brussels",
      location: "Theokot, Studentenwijk Arenberg",
    },
  });
  return {
    id: "ticket-changed",
    title: "Een ticket van type gewijzigd door het beheer",
    when: "Wanneer iemand op het tabblad Deelnemers \"Type wijzigen\" gebruikt en \"Mail de koper\" aan laat staan, via de ticket-outbox (elke 15 seconden).",
    to: "De koper van de bestelling",
    source: "ticketing",
    file: "lib/ticketing/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Over geld zegt de mail niets: het betaalde bedrag blijft staan en een verschil regelt de organisator buiten de site. Wat de deelnemer moet doen, hoort in het bericht.",
      "Het bericht is optioneel; zonder valt het kader weg.",
      "De code en de QR blijven dezelfde, en dat zegt de mail uitdrukkelijk: anders zoekt de deelnemer een nieuw ticket.",
    ],
  };
}

function attendeeMessagePreview(): MailPreview {
  const mail = attendeeMessageMail({
    locale: "nl",
    to: "wannes@voorbeeld.test",
    name: "Wannes",
    eventName: "Voorbeeldcantus",
    subject: "Praktische info voor morgen",
    message:
      "De deuren gaan open om 20u. Breng je studentenkaart mee: daarmee checken we je in.\n\nTot morgen!",
    senderName: "Voorbeeldpost",
    replyTo: "cantus@vtk.be",
    event: {
      startsAt: SAMPLE_START,
      timeZone: "Europe/Brussels",
      location: "Theokot, Studentenwijk Arenberg",
    },
  });
  return {
    id: "ticket-attendee-message",
    title: "Een bericht aan de deelnemers",
    when: "Wanneer iemand op het tabblad Deelnemers \"Deelnemers mailen\" verstuurt. Via de ticket-outbox, achter de bestelbevestigingen: bij honderden deelnemers duurt het enkele minuten.",
    to: "Elke deelnemer met een geldig ticket die aan de keuze voldoet (tickettypes en/of groepen), één keer per adres; zonder eigen adres de koper",
    source: "ticketing",
    file: "lib/ticketing/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Onderwerp en tekst zijn letterlijk wat de organisator schreef; de taal van de rest kiest die in het formulier.",
      "Antwoorden gaat naar het contactadres van het event. Zonder contactadres zegt de voet waarom de mail binnenkwam.",
      "Het label boven het bericht noemt wie het verstuurde (de naam van het account).",
    ],
  };
}

const SIGNUP_OPENED_NOTES = [
  "Drie manieren om binnen te geraken, elk één keer per lid: een ticketverkoop van VTK bij het evenement (elke verkoop apart, dus de tweede wave is een eigen mail), het formulier bij het evenement, en de externe link wanneer \"deze link opent de inschrijvingen\" aangevinkt staat.",
  "Enkel voor wie al interesse had voor het openging, en tot 24 uur erna; nooit meer zodra het evenement begint of de verkoop sluit.",
  "Gaat er in dezelfde ronde meer open voor hetzelfde lid, dan staat het in één mail.",
  "De private voorverkooplink telt niet mee: die hangt aan een browser, niet aan een account. Wie zo binnen mag, krijgt de mail bij de publieke start.",
  "In het echt staat de banner van het evenement bovenaan de kaart; hier niet, want de voorvertoning laadt geen bestaande foto.",
];

function signupOpenedPreview(): MailPreview {
  const mail = signupOpenedMail({
    locale: "nl",
    firstName: "Voorbeeldlid",
    events: [
      {
        kind: "tickets",
        presalePublicStart: null,
        title: "Voorbeeldcantus",
        start: SAMPLE_START,
        end: new Date(SAMPLE_START.getTime() + 4 * 60 * 60 * 1000),
        allDay: false,
        momentLabel: null,
        location: "Theokot",
        organiser: "Onthaal",
        imageUrl: null,
        eventUrl: "https://vtk.be/kalender/voorbeeldcantus-2026",
        link: { label: "Tickets kopen", url: "https://vtk.be/tickets/voorbeeldcantus" },
      },
    ],
    unsubscribeUrl: "https://vtk.be/uitschrijven?t=voorbeeld",
    accountUrl: "https://vtk.be/account",
    logoUrl: "https://vtk.be/vtk-logo.png",
  });
  return {
    id: "signup-opened",
    title: "De ticketverkoop of de inschrijvingen zijn open",
    when: "Zodra de ticketverkoop, het formulier of de inschrijflink van een evenement opengaat waarin het lid interesse aanduidde. Via de background-worker, elke vijf minuten.",
    to: "Het lid, op zijn voorkeursadres, enkel wanneer de mailinglijst Evenementen aan staat in zijn account",
    source: "calendar",
    file: "lib/calendar/signupOpenedMail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: SIGNUP_OPENED_NOTES,
  };
}

function signupOpenedPresalePreview(): MailPreview {
  const mail = signupOpenedMail({
    locale: "nl",
    firstName: "Voorbeeldlid",
    events: [
      {
        kind: "tickets",
        presalePublicStart: new Date(SAMPLE_START.getTime() - 9 * 24 * 60 * 60 * 1000),
        title: "Voorbeeldgala",
        start: SAMPLE_START,
        end: new Date(SAMPLE_START.getTime() + 8 * 60 * 60 * 1000),
        allDay: false,
        momentLabel: null,
        location: "Voorbeeldzaal",
        organiser: "Galabal",
        imageUrl: null,
        eventUrl: "https://vtk.be/kalender/voorbeeldgala-2026",
        link: { label: "Tickets kopen", url: "https://vtk.be/tickets/voorbeeldgala" },
      },
    ],
    unsubscribeUrl: "https://vtk.be/uitschrijven?t=voorbeeld",
    accountUrl: "https://vtk.be/account",
    logoUrl: "https://vtk.be/vtk-logo.png",
  });
  return {
    id: "signup-opened-presale",
    title: "Je voorverkoop is begonnen",
    when: "Bij de start van de voorverkoop, voor wie interesse aanduidde en erin mag: een praesidiumpost, een erelid, een vaste medewerker of een groep die de beheerder erbij zette. Dezelfde regel als de shop.",
    to: "Het lid, op zijn voorkeursadres, enkel wanneer de mailinglijst Evenementen aan staat in zijn account",
    source: "calendar",
    file: "lib/calendar/signupOpenedMail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Wie deze mail kreeg, krijgt er bij de publieke start geen tweede over dezelfde verkoop.",
      ...SIGNUP_OPENED_NOTES,
    ],
  };
}

function interestReminderPreview(): MailPreview {
  const end = new Date(SAMPLE_START.getTime() + 4 * 60 * 60 * 1000);
  const mail = interestReminderMail({
    locale: "nl",
    firstName: "Voorbeeldlid",
    events: [
      {
        title: "Voorbeeldcantus",
        start: SAMPLE_START,
        end,
        allDay: false,
        momentLabel: null,
        location: "Theokot",
        organiser: "Onthaal",
        imageUrl: null,
        eventUrl: "https://vtk.be/kalender/voorbeeldcantus-2026",
        link: { label: "Tickets kopen", url: "https://vtk.be/tickets/voorbeeldcantus" },
      },
      {
        title: "Voorbeeldloopweek",
        start: new Date(SAMPLE_START.getTime() - 2 * 60 * 60 * 1000),
        end: new Date(SAMPLE_START.getTime() - 60 * 60 * 1000),
        allDay: false,
        momentLabel: "Nachtloop",
        location: "Sportkot",
        organiser: "Sport",
        imageUrl: null,
        eventUrl: "https://vtk.be/kalender/voorbeeldloopweek-2026",
        link: null,
      },
    ],
    unsubscribeUrl: "https://vtk.be/uitschrijven?t=voorbeeld",
    accountUrl: "https://vtk.be/account",
    logoUrl: "https://vtk.be/vtk-logo.png",
  });
  return {
    id: "interest-reminder",
    title: "Morgen: je evenementen",
    when: "De dag voor een evenement waarin het lid interesse aanduidde, om 12u Brusselse tijd. Bij een reeks momenten de dag voor het moment dat het lid aanduidde. Via de background-worker, elke vijf minuten.",
    to: "Het lid, op zijn voorkeursadres, enkel wanneer de mailinglijst Evenementen aan staat in zijn account",
    source: "calendar",
    file: "lib/calendar/interestReminderMail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Eén mail per lid per dag, met al zijn evenementen van morgen erin.",
      "Wie pas na 12u de dag ervoor interesse aanduidt, krijgt geen herinnering meer: die besliste net zelf.",
      "De knop onderaan opent /uitschrijven, dat eerst een klik vraagt; de mail draagt ook List-Unsubscribe, zodat Gmail en Outlook hun eigen uitschrijfknop tonen.",
      "In het echt staat de banner van elk evenement bovenaan zijn kaart; hier niet, want de voorvertoning laadt geen bestaande foto.",
      "In de taal van het lid (User.locale), met de Engelse titel wanneer die er is.",
    ],
  };
}

function weekOverviewPreview(): MailPreview {
  // Een week van maandag 23 tot zondag 29 november 2026.
  const at = (iso: string) => new Date(iso);
  const sample = (event: Partial<WeekOverviewMailEvent> & Pick<WeekOverviewMailEvent, "title" | "start" | "end">): WeekOverviewMailEvent => ({
    allDay: false,
    momentLabel: null,
    location: null,
    organiser: "Activiteiten",
    imageUrl: null,
    eventUrl: "https://vtk.be/kalender/voorbeeld-2026",
    link: null,
    moreThisWeek: 0,
    excerpt: null,
    ...event,
  });
  const mail = weekOverviewMail({
    locale: "nl",
    weekStart: at("2026-11-23T00:00:00+01:00"),
    featured: sample({
      title: "Voorbeeld-TD",
      start: at("2026-11-26T22:00:00+01:00"),
      end: at("2026-11-27T04:00:00+01:00"),
      location: "Recup, Leuven",
      organiser: "Feest",
      eventUrl: "https://vtk.be/kalender/voorbeeld-td-2026",
      link: { label: "Tickets kopen", url: "https://vtk.be/tickets/voorbeeld-td" },
      excerpt: "De laatste TD voor de blok. Drie dj's, de hele nacht, en de eerste tweehonderd binnen krijgen een jeton.",
    }),
    others: [
      sample({
        title: "Voorbeeldlezing",
        start: at("2026-11-23T12:30:00+01:00"),
        end: at("2026-11-23T13:30:00+01:00"),
        location: "Campus Arenberg, aula 200C",
        organiser: "Career",
      }),
      sample({
        title: "Voorbeeldcantus",
        start: at("2026-11-24T20:00:00+01:00"),
        end: at("2026-11-25T01:00:00+01:00"),
        location: "Theokot",
        organiser: "Cantus",
        link: { label: "Tickets kopen", url: "https://vtk.be/tickets/voorbeeldcantus" },
      }),
      sample({
        title: "Voorbeeldloopweek",
        momentLabel: "Ochtendloop",
        start: at("2026-11-25T07:30:00+01:00"),
        end: at("2026-11-25T08:30:00+01:00"),
        location: "Sportkot",
        organiser: "Sport",
        moreThisWeek: 2,
      }),
    ],
    reminders: [
      { kind: "ticketSale", at: at("2026-11-25T12:00:00+01:00"), title: "Voorbeeldgalabal", url: "https://vtk.be/tickets/voorbeeldgalabal" },
      { kind: "formCloses", at: at("2026-11-27T23:59:00+01:00"), title: "Inschrijving voorbeeldreis", url: "https://vtk.be/formulieren/voorbeeldreis" },
    ],
    calendarUrl: "https://vtk.be/kalender",
    unsubscribeUrl: "https://vtk.be/uitschrijven?t=voorbeeld",
    accountUrl: "https://vtk.be/account",
    logoUrl: "https://vtk.be/vtk-logo.png",
  });
  return {
    id: "week-overview",
    title: "Weekmail: deze week bij VTK",
    when: `Elke zaterdag vanaf ${WEEK_OVERVIEW_SEND_HOUR}u Brusselse tijd, over de week van maandag tot en met zondag die komt. Lag de worker plat, dan nog op zondag, nooit meer zodra de week begonnen is. Via de background-worker, elke vijf minuten, in rondes van 300 leden.`,
    to: "Elk actief lid met de mailinglijst Evenementen aan, op zijn voorkeursadres",
    source: "calendar",
    file: "lib/calendar/weekOverviewMail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Een week zonder gepubliceerde evenementen geeft geen mail.",
      "Bovenaan staat wat met de ster in /admin/kalender uitgelicht is; anders het eerste evenement met tickets of een inschrijving, en anders het eerste van de week.",
      "Een evenement met momenten staat één keer, op het eerste moment van de week, met hoe vaak het nog terugkomt.",
      "Wie de doelgroepfilter op /account aanzette, krijgt enkel wat hij op de kalender ziet; blijft er niets over, dan geen mail.",
      "Niet vergeten: een publieke ticketverkoop die opent of een inschrijving bij een evenement die sluit, tussen het versturen en het einde van de week.",
      "In het echt staat de affiche van het uitgelichte evenement over de hele breedte en heeft elk evenement in de lijst een kleine foto; hier niet, want de voorvertoning laadt geen bestaande foto.",
      "In de taal van het lid (User.locale). Draagt List-Unsubscribe, zodat Gmail en Outlook hun eigen uitschrijfknop tonen.",
    ],
  };
}

function accountPreviews(): MailPreview[] {
  const name = "Wannes Voorbeeld";
  const verification = accountVerificationMail({
    name,
    locale: "nl",
    url: "https://vtk.be/registreren/bevestigen?token=voorbeeld",
  });
  const reset = passwordResetMail({
    name,
    locale: "nl",
    url: "https://vtk.be/wachtwoord-vergeten/nieuw?token=voorbeeld",
  });
  const managed = managedPasswordSetupMail({
    name,
    locale: "nl",
    url: "https://vtk.be/wachtwoord-vergeten/nieuw?token=voorbeeld",
  });
  return [
    {
      id: "account-verification",
      title: "Bevestig je VTK-account",
      when: "Meteen nadat iemand zelf een account aanmaakt met een e-mailadres.",
      to: "Het opgegeven adres",
      source: "account",
      file: "lib/accountMail.ts",
      ...verification,
      notes: ["De link blijft zeven dagen geldig.", "Ook in het Engels, voor wie de site in het Engels gebruikt."],
    },
    {
      id: "account-reset",
      title: "Nieuw wachtwoord",
      when: "Wanneer iemand op /wachtwoord-vergeten een nieuw wachtwoord aanvraagt.",
      to: "Het adres van het account",
      source: "account",
      file: "lib/accountMail.ts",
      ...reset,
      notes: ["De link blijft één uur geldig en werkt één keer."],
    },
    {
      id: "account-managed",
      title: "Blijf toegang houden (alumni)",
      when: "Wanneer een beheerder een toegangslink stuurt naar iemand wiens KU Leuven-login wegvalt.",
      to: "Het persoonlijke adres van het lid",
      source: "account",
      file: "lib/accountMail.ts",
      ...managed,
      notes: [
        "Dezelfde resetpagina als hierboven, maar zonder te beweren dat de ontvanger de mail zelf aanvroeg.",
      ],
    },
  ];
}

function shiftPreviews(): MailPreview[] {
  const shift = {
    name: "Fakbar: tap 22u-1u",
    startTime: SAMPLE_START,
    endTime: new Date(SAMPLE_START.getTime() + 3 * 60 * 60 * 1000),
    location: "Fakbar Letteren",
    reward: 2,
  };
  const dayBefore = shiftReminderMail("dayBefore", { name: "Wannes", locale: "NL" }, shift);
  const soon = shiftReminderMail("soon", { name: "Wannes", locale: "NL" }, shift);
  const replaced = shiftReplacedMail({ name: "Wannes", locale: "NL" }, shift);
  const ride = shiftReminderMail("dayBefore", { name: "Wannes", locale: "NL" }, {
    name: "C&G: bijrijden",
    startTime: SAMPLE_START,
    endTime: new Date(SAMPLE_START.getTime() + 2 * 60 * 60 * 1000),
    location: "Loods Logistiek",
    reward: 1,
    ride: { driver: { name: "Arne Janssens", phone: "0470 12 34 56" } },
  });
  return [
    {
      id: "shift-day-before",
      title: "Morgen sta je ingepland",
      when: "24 uur voor de start van de shift, via de shift-worker (elke vijf minuten).",
      to: "Wie voor de shift ingeschreven is en de herinnering aan heeft staan",
      source: "shifts",
      file: "lib/shift/reminders.ts",
      ...dayBefore,
      notes: [
        "Wie zich later dan het venster inschrijft, krijgt die herinnering niet meer: anders leest ze als \"morgen\" terwijl de shift straks begint.",
        "Elk lid kan de twee herinneringen apart uitzetten in zijn profiel.",
      ],
    },
    {
      id: "shift-day-before-ride",
      title: "Morgen sta je ingepland, op een bijrijdshift",
      when: "Zoals de herinnering hierboven, voor een shift die in /admin/shiften aan een rit van de uitleendienst hangt.",
      to: "Wie voor de shift ingeschreven is en de herinnering aan heeft staan",
      source: "shifts",
      file: "lib/shift/reminders.ts",
      ...ride,
      notes: [
        "De chauffeur en zijn nummer komen van de rit, op het moment dat de mail vertrekt; zette Logistiek intussen iemand anders op de rit, dan staat die erin.",
        "Staat er nog geen chauffeur op de rit, dan zegt de mail dat het nog niet gekend is en verwijst ze naar vtk.be/shift.",
        "Ook de mail van twee uur vooraf draagt deze regel.",
      ],
    },
    {
      id: "shift-soon",
      title: "Straks sta je ingepland",
      when: "2 uur voor de start van de shift.",
      to: "Wie voor de shift ingeschreven is en de herinnering aan heeft staan",
      source: "shifts",
      file: "lib/shift/reminders.ts",
      ...soon,
    },
    {
      id: "shift-replaced",
      title: "Een student neemt je plaats in",
      when: "Meteen, wanneer een student zich inschrijft op een volle shift waarop dit praesidiumlid aanduidde dat een student zijn plaats mocht innemen.",
      to: "Het praesidiumlid dat vervangen werd",
      source: "shifts",
      file: "lib/shift/replace.ts",
      ...replaced,
      notes: [
        "Vervangen wordt de laatst ingeschreven vervangbare deelnemer; een ander praesidiumlid neemt die plaats nooit in.",
        "De student ziet niet dat hij iemand vervangt: voor hem stond die plaats als vrij.",
        "Vertrekt de mail niet, dan blijft de vervanging staan; de fout komt in de log.",
      ],
    },
  ];
}

function palPlusPreviews(): MailPreview[] {
  const PAGE = "https://vtk.be/pal-plus";
  const CALENDAR = "https://vtk.be/api/pal-plus/sessie/voorbeeld";
  const session: PalPlusMailSession = {
    courseLabel: "Voorbeeldvak (H00X0A)",
    description: "De oefeningen van hoofdstuk 3, met de examenvraag van vorig jaar.",
    startsAt: SAMPLE_START,
    endsAt: new Date(SAMPLE_START.getTime() + 2 * 60 * 60 * 1000),
    roomLabel: "200K 00.06 (Aula)",
    tutorNames: ["Robbe"],
  };
  const common = { source: "palPlus" as const, file: "lib/palPlusMail.ts" };
  const HOUR = 60 * 60 * 1000;
  const moments = {
    lines: palPlusMomentLines(
      [
        { startsAt: SAMPLE_START, endsAt: new Date(SAMPLE_START.getTime() + 2 * HOUR) },
        { startsAt: new Date(SAMPLE_START.getTime() + 47 * HOUR), endsAt: new Date(SAMPLE_START.getTime() + 49 * HOUR) },
      ],
      "nl",
    ),
    note: "Liefst voor de tussentoets.",
  };
  const tags = ["Oefeningen", "Hoofdstuk 3"];
  const replyNote = "Afzender VTK Onderwijs (`MAIL_FROM_PAL_PLUS`); antwoorden gaat naar het adres van de post Onderwijs.";

  return [
    {
      id: "pal-plus-received",
      title: "Je aanbod is binnen",
      when: "Meteen na het indienen op /pal-plus, van een aanbod of van een hulpvraag.",
      to: "Wie indiende",
      ...common,
      ...palPlusRequestReceivedMail({
        locale: "nl",
        name: "Fien",
        kind: "GIVE",
        courseLabel: session.courseLabel,
        description: session.description,
        tags,
        moments,
        coTutorName: "Lien",
        pageUrl: PAGE,
      }),
      notes: [
        "Bij een hulpvraag zegt de mail dat Onderwijs de vraag eerst nakijkt en dat er een mail volgt zodra ze online staat; de momenten vallen dan weg.",
        "De zin over de medetutor staat er enkel wanneer er een r-nummer opgegeven werd.",
        replyNote,
      ],
    },
    {
      id: "pal-plus-cotutor-invite",
      title: "Geef je mee een PAL+-sessie?",
      when: "Meteen na een aanbod met een r-nummer in \"Samen met\".",
      to: "De opgegeven medetutor",
      ...common,
      ...palPlusCoTutorInvitationMail({
        locale: "nl",
        name: "Lien",
        inviterName: "Fien",
        courseLabel: session.courseLabel,
        description: session.description,
        tags,
        moments,
        pageUrl: PAGE,
      }),
      notes: [
        "Antwoorden op deze mail gaat naar wie het aanbod indiende.",
        "Bevestigen of weigeren kan zolang het aanbod bij Onderwijs wacht; daarna vervalt de uitnodiging.",
      ],
    },
    {
      id: "pal-plus-cotutor-answer",
      title: "Jullie geven de sessie samen",
      when: "Zodra de medetutor bevestigt of weigert.",
      to: "Wie het aanbod indiende",
      ...common,
      ...palPlusCoTutorAnsweredMail({
        locale: "nl",
        name: "Fien",
        coTutorName: "Lien",
        accepted: true,
        courseLabel: session.courseLabel,
        pageUrl: PAGE,
      }),
      notes: ["Bij een weigering zegt de mail dat het aanbod blijft staan met één tutor."],
    },
    {
      id: "pal-plus-notify-onderwijs",
      title: "Nieuwe aanvraag (naar Onderwijs)",
      when: "Meteen na het indienen, samen met de bevestiging hierboven.",
      to: "Het adres van de post Onderwijs: het lijstadres uit Mailinglijsten, anders onderwijs@vtk.be",
      ...common,
      ...palPlusNewRequestNotificationMail({
        kind: "FOLLOW",
        submitterName: "Fien",
        submitterEmail: "fien@voorbeeld.test",
        courseLabel: "Statica",
        courseTyped: true,
        description: "Ik snap de vrijlichaamsdiagrammen niet, vooral met de scharnieren.",
        tags: ["Oefeningen", "Scharnieren"],
        moments: null,
        coTutorName: null,
        preferredPeriod: "voor het examen in januari",
        respondsToLabel: null,
        adminUrl: "https://vtk.be/admin/pal-plus",
      }),
      notes: ["Antwoorden op deze mail gaat naar de indiener, niet naar Onderwijs zelf.", "Altijd in het Nederlands: het is interne post."],
    },
    {
      id: "pal-plus-published",
      title: "Je vraag staat online",
      when: "Zodra Onderwijs een hulpvraag nakijkt en online zet.",
      to: "Wie de vraag stelde",
      ...common,
      ...palPlusRequestPublishedMail({
        locale: "nl",
        name: "Fien",
        courseLabel: session.courseLabel,
        description: session.description,
        pageUrl: PAGE,
      }),
    },
    {
      id: "pal-plus-accepted",
      title: "Je aanbod is aanvaard",
      when: "Zodra Onderwijs een aanbod aanvaardt zonder al een moment te kiezen (\"Aanvaard, moment volgt\").",
      to: "Wie het aanbod indiende, en de medetutor als die al bevestigde",
      ...common,
      ...palPlusRequestAcceptedMail({
        locale: "nl",
        name: "Fien",
        courseLabel: session.courseLabel,
        moments,
        pageUrl: PAGE,
      }),
      notes: [
        "Plant Onderwijs het aanbod meteen, dan komt deze mail niet: dan volgt enkel \"Je geeft een PAL+-sessie\".",
        "Bij een oud aanbod zonder momenten zegt de mail dat Onderwijs een moment met de tutor afspreekt.",
        replyNote,
      ],
    },
    {
      id: "pal-plus-closed",
      title: "Je vraag komt niet online",
      when: "Zodra Onderwijs een aanvraag sluit; de reden is verplicht en staat erin.",
      to: "Wie indiende",
      ...common,
      ...palPlusRequestClosedMail({
        locale: "nl",
        name: "Fien",
        kind: "FOLLOW",
        wasOnline: false,
        courseLabel: "Statica",
        reason: "Dit vak valt buiten wat PAL+ aanbiedt. Probeer het oefenzittingsforum van het vak.",
        pageUrl: PAGE,
      }),
      notes: [
        "Drie varianten: een aanbod dat niet ingepland wordt, een vraag die bij het nakijken gesloten wordt (hierboven), en een vraag die al online stond.",
      ],
    },
    {
      id: "pal-plus-tutor",
      title: "Je geeft een PAL+-sessie",
      when: "Zodra iemand tutor wordt van een sessie die nog moet beginnen: bij het plannen, of later toegevoegd.",
      to: "De nieuwe tutor",
      ...common,
      ...palPlusTutorAssignedMail({
        locale: "nl",
        name: "Robbe",
        session,
        fromOffer: true,
        reward: 2,
        coTutorNames: [],
        pageUrl: PAGE,
        calendarUrl: CALENDAR,
      }),
      notes: [
        "De pil met bonnetjes valt weg voor een praesidiumlid, dat er geen verdient.",
        "Kwam de sessie uit het aanbod van deze tutor, dan zegt de eerste zin dat het aanbod aanvaard is.",
        "Een achteraf ingevoerde sessie (al voorbij) geeft geen mail.",
      ],
    },
    {
      id: "pal-plus-for-request",
      title: "Er is een sessie voor je vraag",
      when: "Zodra Onderwijs een sessie plant of aanpast die een hulpvraag beantwoordt.",
      to: "Wie de vraag stelde en wie ze steunde, behalve wie al tutor of ingeschreven is",
      ...common,
      ...palPlusSessionForRequestMail({
        locale: "nl",
        name: "Fien",
        role: "asker",
        session,
        pageUrl: PAGE,
        calendarUrl: CALENDAR,
      }),
      notes: ["Wie de vraag steunde, krijgt dezelfde mail met een eigen aanhef.", "Wie twee gekoppelde vragen steunde, krijgt ze één keer."],
    },
    {
      id: "pal-plus-changed",
      title: "Je PAL+-sessie is verplaatst",
      when: "Zodra Onderwijs het moment of het lokaal van een geplande sessie verandert.",
      to: "De tutors en de ingeschrevenen",
      ...common,
      ...palPlusSessionChangedMail({
        locale: "nl",
        name: "Fien",
        role: "attendee",
        session,
        change: {
          previousMoment: {
            startsAt: new Date(SAMPLE_START.getTime() - 24 * 60 * 60 * 1000),
            endsAt: new Date(SAMPLE_START.getTime() - 22 * 60 * 60 * 1000),
          },
          previousRoom: { label: null },
        },
        pageUrl: PAGE,
        calendarUrl: CALENDAR,
      }),
      notes: [
        'Verandert enkel het lokaal, dan heet de mail "Lokaal bekend" (eerst lag het nog niet vast) of "Ander lokaal".',
        "Een andere omschrijving of een ander maximum geeft geen mail.",
      ],
    },
    {
      id: "pal-plus-reminder",
      title: "Morgen geef je PAL+",
      when: "24 uur voor de start, via de background-worker (elke vijf minuten).",
      to: "Elke tutor en elke ingeschrevene, één keer per moment",
      ...common,
      ...palPlusSessionReminderMail({
        locale: "nl",
        name: "Robbe",
        role: "tutor",
        session,
        attendeeCount: 7,
        pageUrl: PAGE,
        calendarUrl: CALENDAR,
      }),
      notes: [
        "Wie zich pas binnen 24 uur voor de start inschrijft of tutor wordt, krijgt ze niet meer.",
        "Verschuift het moment, dan komt er een nieuwe herinnering voor het nieuwe moment.",
        "De ingeschrevenen krijgen een eigen versie, met de vraag zich uit te schrijven als ze toch niet kunnen.",
      ],
    },
    {
      id: "pal-plus-cancelled",
      title: "Deze PAL+-sessie gaat niet door",
      when: "Zodra Onderwijs een sessie annuleert die nog moest beginnen.",
      to: "De tutors en de ingeschrevenen",
      ...common,
      ...palPlusSessionCancelledMail({
        locale: "nl",
        name: "Fien",
        role: "attendee",
        session,
        reason: "De tutor is ziek. We plannen een nieuwe datum.",
        pageUrl: PAGE,
      }),
      notes: ["Een sessie die achteraf geannuleerd wordt omdat ze niet doorging, geeft geen mail."],
    },
  ];
}

function theokotPreviews(): MailPreview[] {
  const invalidated = meetingReservationInvalidatedMail(
    { name: "Wannes", locale: "NL" },
    {
      meetingLabel: "Grocomeet",
      dateLabel: "dinsdag 6 oktober",
      reason: "Theokot is die dag gesloten.",
      url: "https://vtk.be/theokot/grocomeet",
    },
  );
  const noShow = noShowWarningMail({ name: "Wannes", locale: "NL" }, "dinsdag 6 oktober");
  const releasedNoShow = noShowWarningMail({ name: "Wannes", locale: "NL" }, "dinsdag 6 oktober", "released");
  const cancelled = orderCancelledMail(
    { name: "Wannes", locale: "NL" },
    {
      dateLabel: "dinsdag 6 oktober",
      reason: "Er waren minder broodjes beschikbaar dan er gereserveerd waren.",
      itemsLabel: "1\u00d7 Broodje voorbeeld",
      url: "https://vtk.be/theokot",
    },
  );
  const takenOver = orderTakenOverMail(
    { name: "Wannes", locale: "NL" },
    {
      dateLabel: "dinsdag 6 oktober",
      itemLabel: "Broodje voorbeeld",
      remaining: 1,
      canTakeBack: true,
      url: "https://vtk.be/theokot",
    },
  );
  const rental = newRentalNotificationMail({
    rental: {
      id: "voorbeeld",
      responsibleName: "Wannes Voorbeeld",
      email: "wannes@voorbeeld.test",
      phone: "0470 00 00 00",
      startsAt: SAMPLE_START,
      endsAt: new Date(SAMPLE_START.getTime() + 5 * 60 * 60 * 1000),
      purpose: "Receptie na een doctoraatsverdediging",
      attendees: 60,
      depositChoice: "TRANSFER",
      remarks: null,
      renterType: "EXTERNAL",
      locale: "nl",
      extraAnswers: [],
      clashes: [],
    },
    approveUrl: "https://vtk.be/theokot/verhuur/beslissing/voorbeeld-ja",
    rejectUrl: "https://vtk.be/theokot/verhuur/beslissing/voorbeeld-nee",
    adminUrl: "https://vtk.be/admin/theokot/verhuur",
  });
  // Dezelfde melding voor een aanvraag over twee weken: daar draagt "Wanneer"
  // beide datums, en dat zie je anders pas wanneer een post de zaal zo vraagt.
  const multiDayStart = new Date("2027-01-30T08:00:00.000Z");
  const multiDayRental = newRentalNotificationMail({
    rental: {
      id: "voorbeeld-meerdaags",
      responsibleName: "Wannes Voorbeeld",
      email: "wannes@voorbeeld.test",
      phone: "0470 00 00 00",
      startsAt: multiDayStart,
      endsAt: new Date("2027-02-12T17:00:00.000Z"),
      purpose: "[Cudi] Boekenverkoop tweede semester",
      attendees: 20,
      depositChoice: "NVT",
      remarks: null,
      renterType: "INTERNAL",
      locale: "nl",
      extraAnswers: [],
      clashes: [],
    },
    approveUrl: "https://vtk.be/theokot/verhuur/beslissing/voorbeeld-ja",
    rejectUrl: "https://vtk.be/theokot/verhuur/beslissing/voorbeeld-nee",
    adminUrl: "https://vtk.be/admin/theokot/verhuur",
  });
  return [
    {
      id: "theokot-invalidated",
      title: "Je broodje kan niet meer",
      when: "Wanneer het aanbod van een verkoopdag verandert of Theokot dicht gaat, en een gereserveerd broodje daardoor wegvalt.",
      to: "Wie het broodje reserveerde",
      source: "theokot",
      file: "lib/mail.ts",
      ...invalidated,
      notes: ["Zegt meteen waar er opnieuw gekozen kan worden; een melding zonder uitweg laat iemand met lege handen achter."],
    },
    {
      id: "theokot-no-show",
      title: "Je bestelling werd niet opgehaald",
      when: "Na het sluiten van de afhaal, voor wie zijn broodjes niet kwam halen. Via de background-worker.",
      to: "Wie de bestelling plaatste",
      source: "theokot",
      file: "lib/mail.ts",
      ...noShow,
    },
    {
      id: "theokot-no-show-released",
      title: "Je vrijgegeven broodjes werden niet overgenomen",
      when: "Na het sluiten van de afhaal, voor wie na de deadline broodjes vrijgaf die niemand overnam. Via de background-worker, in plaats van de gewone no-showmail.",
      to: "Wie de broodjes vrijgaf",
      source: "theokot",
      file: "lib/mail.ts",
      ...releasedNoShow,
      notes: [
        "Voor wie zijn eigen deel wel ophaalde, en voor wie alles vrijgaf. Liet iemand ook zijn eigen broodjes liggen, dan krijgt die de gewone no-showmail.",
        "Telt voor een ban zoals elke no-show (`NO_SHOW_WHERE`).",
      ],
    },
    {
      id: "theokot-order-cancelled",
      title: "Je bestelling is geannuleerd",
      when: "Wanneer een verkoopdag verwijderd wordt, of wanneer het aanbod van een dag onder het aantal gereserveerde broodjes gezet wordt en de laatste bestellingen sneuvelen.",
      to: "Wie de bestelling plaatste",
      source: "theokot",
      file: "lib/mail.ts",
      ...cancelled,
      notes: [
        "Bij het verlagen van het aanbod sneuvelen de laatst geplaatste bestellingen eerst: wie het eerst reserveerde, houdt zijn broodje.",
        "Deze mail houdt de verwerking niet tegen wanneer ze niet vertrekt; de bestelling is dan al geschrapt en de mislukking staat in het maillogboek.",
      ],
    },
    {
      id: "theokot-taken-over",
      title: "Je broodje is overgenomen",
      when: "Wanneer iemand na de deadline een broodje overneemt dat een ander laat annuleerde. Eén mail per overgenomen broodje.",
      to: "Wie het broodje laat annuleerde",
      source: "theokot",
      file: "lib/mail.ts",
      ...takenOver,
      notes: [
        "Zegt hoeveel broodjes er nog vrij staan: wat bij het sluiten van de afhaal overblijft, telt als no-show.",
        "Is het laatste vrijgegeven broodje overgenomen, dan zegt ze dat er geen no-show volgt en valt de knop weg.",
        "Niet wanneer je je eigen vrijgegeven broodje terugneemt: dat is geen overname door iemand anders.",
      ],
    },
    {
      id: "theokot-rental",
      title: "Nieuwe verhuuraanvraag",
      when: "Zodra iemand het verhuurformulier van het Theokot indient.",
      to: "De adressen uit de verhuur-instellingen",
      source: "theokotRental",
      file: "lib/theokotVerhuur-server.ts",
      ...rental,
      notes: [
        "De twee links openen een bevestigingsscherm en versturen zelf niets: een mailclient die links vooruitlaadt zou anders een aanvraag kunnen goedkeuren.",
      ],
    },
    {
      id: "theokot-rental-multiday",
      title: "Nieuwe verhuuraanvraag over meerdere dagen",
      when: "Zodra iemand de zaal via het verhuurformulier voor meerdere dagen na elkaar aanvraagt (het veld \"Tot en met\").",
      to: "De adressen uit de verhuur-instellingen",
      source: "theokotRental",
      file: "lib/theokotVerhuur-server.ts",
      ...multiDayRental,
      notes: [
        "Over meerdere dagen staan beide datums bij \"Wanneer\". In de mails naar de aanvrager draagt {einduur} dan zijn eigen datum (\"vrijdag 12 februari 2027 om 18:00\"), zodat \"van {startuur} tot {einduur}\" in elk sjabloon juist blijft lezen.",
      ],
    },
  ];
}

function afwasPreviews(): MailPreview[] {
  // Een dinsdagnamiddag op de uren van de meegeleverde namiddagshift.
  const input = {
    name: "Wannes",
    locale: "NL" as const,
    groupName: "Activiteiten",
    start: new Date("2026-10-06T12:00:00.000Z"),
    end: new Date("2026-10-06T14:00:00.000Z"),
    what: describeAfwas("3 bakken", ["ECOCUPS", "GLAZEN"], true),
    note: "Cantus",
  };
  const open = {
    name: input.name,
    locale: input.locale,
    groupName: "Onthaal",
    what: describeAfwas("3 bakken", ["ECOCUPS"], true),
    note: "Openingsfuif",
    eventDate: new Date("2026-10-01T10:00:00.000Z"),
    start: null,
    end: null,
  };
  return [
    {
      id: "theokot-afwas-noted",
      title: "Kies een namiddag om af te wassen",
      when: "Zodra iemand buiten de groep (Theokot of Logistiek) afwas voor haar noteert, via de shift-worker (elke vijf minuten).",
      to: "Elk lid van de groep waarvoor de afwas genoteerd werd",
      source: "theokot",
      file: "lib/theokotAfwasMail.ts",
      ...afwasNotedMail({ ...open, notedBy: "Wannes Voorbeeld" }),
      notes: [
        "Niet wanneer de groep het zelf noteerde.",
        "Koos wie noteerde al een namiddag, dan zegt de mail wanneer in plaats van er een te vragen.",
        "Niet meer wanneer de afwas intussen afgevinkt of geannuleerd is.",
      ],
    },
    {
      id: "theokot-afwas-pick",
      title: "Nog geen namiddag gekozen",
      when: "Twee dagen na het noteren, als er dan nog altijd geen namiddag gekozen is. Eén keer per regel.",
      to: "Elk lid van de groep",
      source: "theokot",
      file: "lib/theokotAfwasMail.ts",
      ...afwasPickReminderMail(open),
      notes: ["Ook voor een regel die de groep zelf zonder namiddag noteerde."],
    },
    {
      id: "theokot-afwas-reminder",
      title: "Morgen afwassen in Theokot",
      when: "24 uur voor het begin van de afwasnamiddag, via de shift-worker (elke vijf minuten).",
      to: "Elk lid van de post, werkgroep of jaarwerking die de namiddag boekte, in het werkingsjaar van die dag",
      source: "theokot",
      file: "lib/theokotAfwasMail.ts",
      ...afwasReminderMail(input),
      notes: [
        "Wie binnen de 24 uur boekt, krijgt ze niet: wie net boekte, weet dat het morgen is.",
        "Niet wanneer Theokot die dag dicht is (dan is de melding hieronder al vertrokken), en niet wanneer de afwas al afgevinkt is.",
        "Het uur komt uit de namiddagshift van het sjabloon \"Theokot opening\", niet uit de boeking.",
      ],
    },
    {
      id: "theokot-afwas-closed",
      title: "Theokot is die dag niet open",
      when: "Zodra Theokot de verkoopweek online zet zonder de geboekte dag (of die dag op dicht zet), via de shift-worker. Eén keer per boeking.",
      to: "Elk lid van de groep die de namiddag boekte",
      source: "theokot",
      file: "lib/theokotAfwasMail.ts",
      ...afwasClosedMail(input),
      notes: [
        "Een week waar nog geen enkele verkoopdag voor online staat, telt als open: verder dan een week vooruit is dat de gewone toestand.",
        "De regel blijft op de lijst staan met die namiddag; de groep, Theokot of Logistiek annuleert ze en boekt een andere.",
      ],
    },
  ];
}

function pianoPreview(): MailPreview {
  const mail = pianoConfirmationMail({
    name: "Wannes",
    locale: "NL",
    startsAt: SAMPLE_START,
    endsAt: new Date(SAMPLE_START.getTime() + 60 * 60 * 1000),
  });
  return {
    id: "piano-confirmation",
    title: "Bevestiging van een pianoreservatie",
    when: "Meteen nadat iemand een uur reserveert in lokaal 01.52.",
    to: "Wie reserveerde",
    source: "website",
    file: "lib/piano-reservations.ts",
    ...mail,
    notes: [
      "De speler moet deze mail bij zich hebben: de bewaking van het kasteel mag ernaar vragen. Zie docs/design-decisions.md, \"De bevestigingsmail als bewijs\".",
      "Een mislukte mail blokkeert de reservatie niet; ze staat dan wel gewoon in het overzicht.",
    ],
  };
}

function formPreviews(): MailPreview[] {
  const answers = [
    { label: "Naam", value: "Wannes Voorbeeld" },
    { label: "Studierichting", value: "Burgerlijk ingenieur" },
    { label: "Ik kom mee eten", value: "Ja" },
  ];
  const confirmation = confirmationMail({
    locale: "nl",
    formTitle: "Inschrijving voorbeeldweekend",
    slug: "voorbeeldweekend",
    recipient: "wannes@voorbeeld.test",
    recipientName: "Wannes",
    subject: null,
    body: null,
    answers,
    includeAnswers: true,
    event: null,
  });
  const notification = notificationMail({
    formTitle: "Inschrijving voorbeeldweekend",
    slug: "voorbeeldweekend",
    recipients: ["activiteiten@vtk.be"],
    submitterName: "Wannes Voorbeeld",
    submitterEmail: "wannes@voorbeeld.test",
    answers,
    entryCount: 42,
  });
  return [
    {
      id: "form-confirmation",
      title: "Bevestiging van een inzending",
      when: "Zodra iemand een formulier indient waarvoor een bevestiging aan staat, via de forms-outbox.",
      to: "Wie het formulier invulde",
      source: "forms",
      file: "lib/forms/mail.ts",
      subject: confirmation.subject,
      text: confirmation.text,
      html: confirmation.html,
      notes: [
        "Onderwerp en begeleidende tekst komen per formulier uit de admin; hier staat de standaardtekst omdat dit voorbeeldformulier niets eigen ingevuld heeft.",
        "De antwoorden eronder staan er enkel wanneer de redacteur dat aanvinkte, en een gekoppeld evenement gaat als .ics mee.",
      ],
    },
    {
      id: "form-notification",
      title: "Nieuwe inzending",
      when: "Bij elke inzending, wanneer het formulier meldingsadressen heeft. Een formulier kan in de plaats daarvan een dagelijkse samenvatting krijgen.",
      to: "De meldingsadressen van het formulier",
      source: "forms",
      file: "lib/forms/mail.ts",
      subject: notification.subject,
      text: notification.text,
      html: notification.html,
    },
  ];
}

function notificationPreviews(): MailPreview[] {
  const contact = contactMailBody({
    name: "Wannes Voorbeeld",
    email: "wannes@voorbeeld.test",
    subject: "Vraag over het Theokot",
    message: "Dag VTK,\n\nIs het Theokot open tijdens de blok?\n\nGroeten,\nWannes",
  });
  const takedown = takedownMailBody({
    gallery: "main",
    submission: {
      albumSlug: "voorbeeldweekend-2026",
      assetId: "voorbeeld",
      name: "Wannes Voorbeeld",
      email: "wannes@voorbeeld.test",
      reason: "ON_PHOTO",
      message: "Ik sta hier herkenbaar op en had dat liever niet.",
    },
    albumTitle: "Voorbeeldweekend 2026",
    photoFilename: "DSC_0042.jpg",
    adminUrl: "https://vtk.be/nl/admin/media/verwijderverzoeken",
    albumUrl: "https://vtk.be/nl/media/voorbeeldweekend-2026",
  });
  const lesbezoek = newLesbezoekNotificationMail({
    startsAt: SAMPLE_START,
    course: "Analyse I",
    audience: "Eerste bachelor",
    subject: "Studentenvertegenwoordiging",
    teacherEmail: "professor@voorbeeld.test",
    requesterEmail: "onderwijs@vtk.be",
    organisation: { name: "VTK Onderwijs" },
  });
  const expense = expenseMailDraft({
    postLabel: "Onthaal",
    payerName: "Wannes Voorbeeld",
    description: "Drank openingsreceptie",
    amountCents: 8450,
  });
  return [
    {
      id: "contact",
      title: "Bericht via het contactformulier",
      when: "Zodra iemand /contact invult.",
      to: "info@vtk.be",
      source: "contact",
      file: "lib/contactForm.ts",
      ...contact,
      notes: ["Antwoorden gaat rechtstreeks naar de bezoeker: het reply-to staat op zijn adres."],
    },
    {
      id: "takedown",
      title: "Verzoek om een foto weg te halen",
      when: "Zodra iemand bij een foto in de galerij op \"laat deze foto verwijderen\" klikt.",
      to: "Het adres uit de galerij-instellingen",
      source: "takedowns",
      file: "packages/gallery/src/takedown.ts",
      ...takedown,
      notes: ["Het verzoek staat ook in het beheer; mislukt deze mail, dan is het verzoek niet verloren."],
    },
    {
      id: "lesbezoek",
      title: "Nieuwe lesbezoekaanvraag",
      when: "Zodra een organisatie een lesbezoek aanvraagt.",
      to: "Het meldingsadres uit de lesbezoek-instellingen",
      source: "lesbezoeken",
      file: "lib/lesbezoeken-server.ts",
      ...lesbezoek,
      notes: [
        "De mails naar de professor en de aanvrager zijn geen vaste sjablonen: die stelt iemand op uit een sjabloon in het beheer, met een voorbeeld ernaast.",
      ],
    },
    {
      id: "expense",
      title: "Rekening doorsturen naar de boekhouding",
      when: "Wanneer iemand met rekeningenbeheer in /admin/rekeningen op doorsturen klikt. De site verstuurt ze zelf en zet de rekening dan op doorgestuurd.",
      to: "Het adres van de boekhouder uit de rekeningeninstellingen, of het adres dat in het venster werd ingevuld",
      source: "expenses",
      file: "lib/rekeningen/expenses.ts",
      subject: expense.subject,
      text: expense.body,
      html: expense.html,
      notes: [
        "Het blad voor de boekhouder, met het bonnetje erin, gaat als pdf mee.",
        "Zonder mailserver weigert het doorsturen, zodat er geen blad afgevinkt wordt dat nooit vertrok.",
      ],
    },
  ];
}

function cashRegisterAcceptedPreview(): MailPreview {
  const mail = cashRegisterAcceptedMail({
    locale: "nl",
    name: "Wannes",
    activity: "Voorbeeldcantus",
    date: new Date("2026-10-08T00:00:00.000Z"),
    // 20:00 tot 01:00 Brusselse tijd (zomeruur), over middernacht.
    startsAt: new Date("2026-10-08T18:00:00.000Z"),
    endsAt: new Date("2026-10-08T23:00:00.000Z"),
    postLabel: "Onthaal",
    responsibleName: "Wannes Voorbeeld",
    startCounts: { "50": 40, "100": 25, "200": 25, "500": 5 },
    wantsBancontact: true,
    wantsPayconiq: false,
    bancontactTerminals: ["Evenementen"],
    payconiqAccounts: [],
    contactEmail: "beheer@vtk.be",
    url: "https://vtk.be/admin/kassas/voorbeeld",
  });
  return {
    id: "cash-register-accepted",
    title: "Je kassa is aanvaard",
    when: "Zodra iemand met kassabeheer in /admin/kassas op \"Aanvaarden en mailen\" klikt.",
    to: "Wie de kassa aanvroeg: het gekoppelde @vtk.be-adres, anders voornaam.achternaam@vtk.be (werkgroep.voornaam.achternaam@vtk.be bij een werkgroep). Bij BEST het voorkeursadres.",
    source: "cashRegisters",
    file: "lib/kassas/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Het reply-to staat op het adres van Beheer uit de kassa-instellingen, dus een antwoord komt bij hen terecht.",
      "De mail toont de startkassa en de toestellen zoals Beheer ze in het aanvaardformulier zette: het standaardwisselgeld voor wat de post aanduidde, met de aantallen die Beheer nog bijstelde.",
      "Een kassa van voor oktober 2026 heeft geen uren; dan valt de regel \"Uur\" weg.",
      "Heeft de aanvrager geen account meer, dan vertrekt er niets en zegt de melding in het beheer dat.",
    ],
  };
}

function cashRegisterCountedPreview(): MailPreview {
  const mail = cashRegisterCountedMail({
    locale: "nl",
    name: "Wannes",
    activity: "Voorbeeldcantus",
    date: new Date("2026-10-08T00:00:00.000Z"),
    postLabel: "Onthaal",
    result: {
      startCents: 15000,
      endCents: 64250,
      cashCents: 49250,
      bancontactCents: 31075,
      payconiqCents: 0,
      ticketCents: 0,
      voucherCents: 2400,
      totalCents: 82725,
    },
    url: "https://vtk.be/admin/kassas/voorbeeld",
  });
  return {
    id: "cash-register-counted",
    title: "Je kassa is geteld",
    when: "Zodra iemand met kassabeheer op de pagina van een getelde kassa op \"Mail sturen\" klikt. Vertrekt nooit vanzelf.",
    to: "Wie de kassa aanvroeg, op hetzelfde adres als de mail van de aanvaarding",
    source: "cashRegisters",
    file: "lib/kassas/mail.ts",
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    notes: [
      "Staat de kassa nog voor \"doorgegeven\", dan schuift ze daarheen op: pas vanaf daar ziet de post het resultaat op de pagina waar de mail naartoe linkt.",
      "Bancontact, Payconiq, ticketverkoop en bonnen krijgen geen regel wanneer ze nul zijn.",
      "De opmerking van Beheer bij het tellen staat er niet in; die is enkel voor Beheer.",
      "Opnieuw sturen kan, bijvoorbeeld na een rechtgezette telling. De mail toont dan de nieuwe cijfers.",
    ],
  };
}

function urenloopPreviews(): MailPreview[] {
  const download = urenloopDownloadCodeMail({ code: "123456", minutes: 15 });
  const pair = urenloopPairCodeMail({ code: "123456", minutes: 15 });
  return [
    {
      id: "urenloop-download",
      title: "Code om de app te downloaden",
      when: "Wanneer iemand met een toegelaten adres een code aanvraagt op de downloadpagina.",
      to: "Het opgegeven adres, enkel wanneer het op de lijst staat",
      source: "urenloopApp",
      file: "lib/urenloopAppMail.ts",
      ...download,
      notes: [
        "Staat het adres niet op de lijst, dan vertrekt er niets en krijgt de aanvrager toch hetzelfde antwoord: anders is het formulier een manier om de lijst uit te lezen.",
      ],
    },
    {
      id: "urenloop-pair",
      title: "Code om een computer te koppelen",
      when: "Wanneer de app zelf een koppelcode aanvraagt.",
      to: "Het opgegeven adres, enkel wanneer het op de lijst staat",
      source: "urenloopApp",
      file: "lib/urenloopAppMail.ts",
      ...pair,
    },
  ];
}

/** Een vaste basis-URL, zodat de voorvertoning niet afhangt van de omgeving. */
const LOGISTIEK_URL = "https://logistiek.vtk.be";
const LOGISTIEK_FILE = "packages/mail/src/logistiek.ts";

function uitleendienstPreviews(): MailPreview[] {
  const trip: TripMailFacts = {
    title: "Tafels naar de voorbeeldzaal",
    eventName: "Voorbeeldgala",
    start: "za 3 okt. 2026 14:00",
    end: "za 3 okt. 2026 16:00",
    startDate: "za 3 okt. 2026",
    vehicle: "Kar",
    pickupAddress: "Logikot",
    destination: "Voorbeeldzaal, Arenberg",
    cargoNote: "20 tafels en 8 banken",
  };
  const reservation = (cancelled?: { wasApproved: boolean }) =>
    reservationRequestSummary({
      id: "voorbeeld",
      requestName: "Voorbeeldgala",
      requester: "Feest",
      userName: "Wannes Voorbeeld",
      pickupDate: "vr 2 okt. 2026",
      returnDate: "ma 5 okt. 2026",
      lines: [
        { quantity: 4, name: "Statafel" },
        { quantity: 2, name: "Spot" },
      ],
      delivery: true,
      memberNote: "Graag voor 14 uur klaar.",
      baseUrl: LOGISTIEK_URL,
      cancelled,
    });
  const tripSummary = (cancelled?: Parameters<typeof tripRequestSummary>[0]["cancelled"]) =>
    tripRequestSummary({
      id: "voorbeeld",
      title: trip.title,
      purpose: trip.title,
      eventName: trip.eventName,
      requester: "Feest",
      userName: "Wannes Voorbeeld",
      legs: [{ start: trip.start, end: trip.end, vehicle: trip.vehicle }],
      cargoNote: trip.cargoNote,
      helpers: [{ name: "Lotte Voorbeeld", phone: "0470 00 00 00" }],
      pickupAddress: trip.pickupAddress,
      destination: trip.destination,
      memberNote: null,
      baseUrl: LOGISTIEK_URL,
      cancelled,
    });

  const approved = reservationDecisionMail({
    locale: "nl",
    recipientName: "Wannes",
    event: "APPROVED",
    requestName: "Voorbeeldgala",
    pickupDate: "vr 2 okt. 2026",
    returnDate: "ma 5 okt. 2026",
    lines: [
      { quantity: 4, requestedQuantity: 6, name: "Statafel", note: "liefst de hoge" },
      { quantity: 2, name: "Spot", adminNote: "staat klaar bij het rek" },
      { quantity: 1, name: "Rookmachine", adminNote: "is in herstelling", refused: true },
    ],
    flesserkeLines: [{ quantity: 3, name: "Bak cola" }],
    detail: "Betalen gebeurt aan de balie bij het afhalen.",
    teamNote: "Afhalen kan tussen 18u en 19u.",
    baseUrl: LOGISTIEK_URL,
  });
  // Een flesserke-aanvraag die per lijn beslist werd (M26): een lager aantal,
  // een geweigerde lijn, en een nota bij een lijn.
  const flesserkeApproved = reservationDecisionMail({
    locale: "nl",
    recipientName: "Wannes",
    event: "APPROVED",
    requestName: "Voorbeeldcantus",
    pickupDate: "do 8 okt. 2026",
    returnDate: "vr 9 okt. 2026",
    lines: [],
    flesserkeLines: [
      { quantity: 4, requestedQuantity: 6, name: "Bak Jupiler", adminNote: "meer is er niet voor die dag" },
      { quantity: 2, name: "Bak cola" },
      { quantity: 10, name: "Chips paprika", adminNote: "vervalt voor de cantus", refused: true },
    ],
    detail: null,
    teamNote: "Afhalen in de kelder vanaf 17u.",
    baseUrl: LOGISTIEK_URL,
  });
  const rejected = reservationDecisionMail({
    locale: "nl",
    recipientName: "Wannes",
    event: "REJECTED",
    requestName: "Voorbeeldquiz",
    pickupDate: "vr 2 okt. 2026",
    returnDate: "ma 5 okt. 2026",
    lines: [{ quantity: 10, name: "Statafel" }],
    detail: "Alle statafels zijn dat weekend al weg.",
    baseUrl: LOGISTIEK_URL,
  });
  // Het Theokot leent zijn eigen materiaal uit; zelfde mail, met het Theokot als
  // wie er besliste.
  const theokotApproved = reservationDecisionMail({
    locale: "nl",
    team: "theokot",
    recipientName: "Wannes",
    event: "APPROVED",
    requestName: "Voorbeeldspelavond",
    pickupDate: "do 8 okt. 2026",
    returnDate: "vr 9 okt. 2026",
    lines: [
      { quantity: 1, name: "Catan" },
      { quantity: 40, requestedQuantity: 60, name: "Wijnglazen" },
    ],
    detail: null,
    teamNote: "Afhalen kan tijdens de openingsuren.",
    baseUrl: LOGISTIEK_URL,
  });
  const theokotDigest = teamDigestMail({ kind: "theokot", baseUrl: LOGISTIEK_URL, requests: [reservation()] });
  const tripApproved = tripDecisionMail({
    locale: "nl",
    recipientName: "Wannes",
    event: "APPROVED",
    purpose: trip.title,
    legs: [
      { leg: "HEEN", start: trip.start, end: trip.end, vehicle: "Kar" },
      { leg: "TERUG", start: "zo 4 okt. 2026 10:00", end: "zo 4 okt. 2026 12:00", vehicle: "Kar" },
    ],
    teamChanges: ["Uren verschoven naar 14:00"],
    baseUrl: LOGISTIEK_URL,
  });
  const handover = tripHandoverMail({
    locale: "nl",
    recipientName: "Lotte",
    groupName: "Sport",
    trip,
    adminNote: "De sleutel hangt in het logikot.",
    baseUrl: LOGISTIEK_URL,
  });
  const driver = tripCancelledDriverMail({ locale: "nl", recipientName: "Jonas", trip, baseUrl: LOGISTIEK_URL });
  const digest = teamDigestMail({ kind: "transport", baseUrl: LOGISTIEK_URL, requests: [tripSummary()] });
  const digestCancelled = teamDigestMail({
    kind: "materiaal",
    baseUrl: LOGISTIEK_URL,
    requests: [reservation()],
    cancellations: [reservation({ wasApproved: true })],
  });
  const digestChanged = teamDigestMail({
    kind: "materiaal",
    baseUrl: LOGISTIEK_URL,
    requests: [],
    changes: [reservation()],
  });

  const decisionNotes = [
    "Zelfde mail bij \"aangepast\" en \"terug open\", met een andere eerste zin; bij een wijziging staat er wat er veranderde.",
    "In de taal van de aanvrager, en in kopie naar het extra adres uit de aanvraag. Wie zelf de actie deed, krijgt niets.",
    "Verlaagde (of verhoogde) Logistiek een aantal, dan staat bij het item hoeveel er gevraagd was (\"6 gevraagd\").",
    "Bij een goedkeuring staat eerst de betaalzin, daarna de \"Nota voor het lid\" die het team bij het goedkeuren schreef (als die er is).",
  ];
  return [
    {
      id: "uitleen-materiaal-beslist",
      title: "Materiaalaanvraag goedgekeurd",
      when: "Zodra Logistiek een materiaal- of flesserke-aanvraag goedkeurt, aanpast of terug openzet.",
      to: "Wie de aanvraag indiende",
      file: LOGISTIEK_FILE,
      ...approved,
      notes: decisionNotes,
    },
    {
      id: "uitleen-flesserke-beslist",
      title: "Flesserke-aanvraag goedgekeurd, per lijn beslist",
      when: "Zodra Logistiek op Bevestigen klikt bij een flesserke-aanvraag waarvan minstens één lijn meegaat. Elke lijn afgevinkt, geweigerd of met een ander aantal, en pas dan deze ene mail.",
      to: "Wie de aanvraag indiende",
      file: LOGISTIEK_FILE,
      ...flesserkeApproved,
      notes: [
        "Dezelfde template als bij materiaal; zonder materiaallijnen heet het blok \"Flesserke\".",
        "Wat het team per lijn afvinkte, weigerde of aanpaste, ziet het lid pas na Bevestigen: tot dan vertrekt er niets.",
        "Een geweigerde lijn staat onder \"Niet toegekend\", met wat er gevraagd was en de nota van Logistiek.",
      ],
    },
    {
      id: "uitleen-materiaal-afgewezen",
      title: "Materiaalaanvraag afgewezen",
      when: "Zodra Logistiek een aanvraag afwijst.",
      to: "Wie de aanvraag indiende",
      file: LOGISTIEK_FILE,
      ...rejected,
      notes: ["De reden is de nota die het team bij het afwijzen schreef."],
    },
    {
      id: "uitleen-rit-beslist",
      title: "Rit goedgekeurd",
      when: "Zodra Logistiek een rit goedkeurt, afwijst, aanpast of terug openzet. Heen en terug zijn één mail.",
      to: "Wie de rit aanvroeg",
      file: LOGISTIEK_FILE,
      ...tripApproved,
      notes: [
        ...decisionNotes,
        "Een rit die het team zelf plande, mailt niemand.",
      ],
    },
    {
      id: "uitleen-rit-doorgegeven",
      title: "Rit doorgegeven aan een post",
      when: "Zodra Logistiek een autorit aan een post of werkgroep doorgeeft, als /beheer/instellingen dat zo zegt.",
      to: "De verantwoordelijken van de post, het postadres of een vast adres (instelling); standaard niemand",
      file: LOGISTIEK_FILE,
      ...handover,
      notes: ["Naar een gedeelde mailbox zonder aanhef en altijd in het Nederlands."],
    },
    {
      id: "uitleen-rit-geannuleerd-chauffeur",
      title: "Rit geannuleerd, aan de chauffeur",
      when: "Zodra de aanvrager een rit annuleert waarop een chauffeur stond.",
      to: "De chauffeur van die rit",
      file: LOGISTIEK_FILE,
      ...driver,
      notes: ["Meteen en niet in de bundel. Annuleert de chauffeur zijn eigen aanvraag, dan vertrekt er niets."],
    },
    {
      id: "uitleen-theokot-beslist",
      title: "Aanvraag bij het Theokot goedgekeurd",
      when: "Zodra het Theokot een aanvraag voor zijn eigen materiaal goedkeurt, afwijst, aanpast of terug openzet.",
      to: "De aanvrager, en in kopie het extra adres uit de aanvraag",
      file: LOGISTIEK_FILE,
      ...theokotApproved,
      notes: ["Dezelfde mail als bij Logistiek, met het Theokot als afzender en zonder betaalzin."],
    },
    {
      id: "uitleen-theokot-team",
      title: "Nieuwe aanvraag, aan het Theokot",
      when: "Hoogstens één keer per uur, en meteen als het binnen het etmaal begint. Ook wanneer een lid zijn aanvraag annuleert.",
      to: "Wie het recht logistiek.theokot heeft; de rol admin en superadmins niet",
      file: LOGISTIEK_FILE,
      ...theokotDigest,
      notes: ["De gedeelde adressen van Logistiek krijgen deze mail niet, en het Theokot krijgt die van Logistiek niet."],
    },
    {
      id: "uitleen-team-nieuw",
      title: "Nieuwe aanvraag, aan het team",
      when: "Hoogstens één keer per uur per soort (materiaal, flesserke, transport), meteen als het binnen het etmaal begint. Wie op Mijn meldingen \"meteen\" koos, krijgt ze per aanvraag zodra ze binnenkomt.",
      to: "De adressen per soort uit /beheer/instellingen, en elk teamlid volgens Mijn meldingen",
      file: LOGISTIEK_FILE,
      ...digest,
      notes: [
        "Met meer aanvragen staan ze genummerd onder elkaar, elk met hun eigen beslislink.",
        "Een teamlid dat zelf koos, valt voor die soort uit de gedeelde lijst: niemand krijgt dezelfde mail twee keer. Over je eigen aanvraag krijg je niets.",
        "Vertrokken er over de aanvragen van één lid het laatste uur al drie mails meteen, dan wacht de volgende op de bundel, ook bij \"meteen\".",
      ],
    },
    {
      id: "uitleen-team-geannuleerd",
      title: "Nieuw en geannuleerd, aan het team",
      when: "In dezelfde bundel: een aanvraag die het team al zag of goedkeurde, en die de aanvrager daarna annuleerde.",
      to: "De adressen per soort uit /beheer/instellingen",
      file: LOGISTIEK_FILE,
      ...digestCancelled,
      notes: [
        "Een aanvraag die het team nog nooit te zien kreeg, verdwijnt bij het annuleren zonder melding.",
        "Enkel annulaties kan ook: dan heet de mail \"materiaalaanvraag geannuleerd\".",
      ],
    },
    {
      id: "uitleen-team-aangepast",
      title: "Aanvraag aangepast, aan een teamlid",
      when: "Wanneer de aanvrager een materiaal-, flesserke- of ritaanvraag aanpast, meteen of in de bundel per uur.",
      to: "Enkel de teamleden die op Mijn meldingen (/beheer/instellingen/meldingen) om aanpassingen vroegen; de gedeelde adressen nooit",
      file: LOGISTIEK_FILE,
      ...digestChanged,
      notes: [
        "De samenvatting is de aanvraag zoals ze nu staat, niet wat er veranderde.",
        "Naast nieuwe of geannuleerde aanvragen in dezelfde bundel staan ze onder een eigen kopje \"Aangepast\", met één nummering.",
        "Een aanpassing aan een aanvraag die het teamlid nog niet zag, valt weg: de bundel brengt dan de aanvraag zoals ze nu is.",
      ],
    },
  ];
}
