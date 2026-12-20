"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@vtk/db";
import { Prisma } from "@prisma/client";
import { deliverWebsiteMail } from "@/lib/email";
import { describeChanges, logAudit } from "@/lib/audit";
import { siteBaseUrl } from "@/lib/calendar/feeds";
import { saveError, saveOk, type SaveState } from "@/lib/saveState";
import {
  formatEuro,
  formatSpentOn,
  parseDateInput,
  toDateInputValue,
  workingYearOf,
} from "@/lib/rekeningen/expenses";
import {
  isPermanentEntryKind,
  PERMANENT_VOUCHERS,
  postSlug,
  voucherCountOf,
  voucherValuesFor,
  type PermanentEntryKind,
  type VoucherCounts,
} from "@/lib/kassas/permanent";
import {
  brusselsToday,
  canEditPermanentEntry,
  canEditRequest,
  CASH_REGISTER_CONFIG_KEY,
  cashRegisterMailTo,
  getCashRegisterConfig,
  requireCashRegisterAccess,
  resultFor,
  terminalConflict,
  ticketIncomeByEvent,
  type CashRegisterAccess,
  type TerminalChoice,
} from "@/lib/kassas/server";
import {
  activityInterval,
  cleanTerminalNames,
  countsTotalCents,
  DENOMINATIONS,
  isCashRegisterStatus,
  normaliseCounts,
  parseAmountInput,
  parseCountInput,
  parsePick,
  PERMANENT_POST_CODES,
  registerInterval,
  resultSharedWithPost,
  startCountsFromPicks,
  statusLabel,
  YEARLY_EVENT_CHOICE,
  YEARLY_EVENT_LABEL,
  type Counts,
  type Denomination,
  type PaymentMethod,
} from "@/lib/kassas/kassa";
import { cashRegisterAcceptedMail, cashRegisterCountedMail } from "@/lib/kassas/mail";
import { rematchOpenTransactions } from "@/lib/inkomsten/server";
import { readAccountingCodeField } from "@/lib/accounting/server";
import { bookedIsAutomatic } from "@/lib/kassas/cashBook";
import { getCashBookStartDate } from "@/lib/kassas/cashBookServer";

const ADMIN_PATHS = ["/admin/kassas", "/en/admin/kassas"];

/**
 * De toestellen, de uren en de code van een aanvaarde kassa bepalen koppelregel
 * 4 van de online inkomsten. Verandert er een, dan koppelen die opnieuw, buiten
 * de afgesloten periodes. Geeft het aantal gewijzigde transacties terug.
 */
async function rematchIncome(): Promise<number> {
  const changed = await rematchOpenTransactions();
  revalidatePath("/admin/inkomsten", "layout");
  return changed;
}

/**
 * Beide talen en elk tabblad: het overzicht, mijn aanvragen en het detail, en
 * het kasboek, dat wat een kassa opbracht uit haar telling leest.
 */
function revalidateCashRegisters(id?: string) {
  for (const path of ADMIN_PATHS) {
    revalidatePath(path);
    revalidatePath(`${path}/mijn`);
    revalidatePath(`${path}/instellingen`);
    revalidatePath(`${path}/kasboek`);
    if (id) revalidatePath(`${path}/${id}`);
  }
}

function text(formData: FormData, name: string, max = 200): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function texts(formData: FormData, name: string): string[] {
  return formData.getAll(name).map((value) => (typeof value === "string" ? value : ""));
}

/**
 * De coupures uit het formulier (`<prefix>5` tot `<prefix>10000`). `null` wanneer
 * elk veld leeg is: bij de eindkassa betekent dat "nog niet geteld", en dat is
 * iets anders dan een kassa met nul euro in. Een ongeldig aantal is een fout.
 */
function readCounts(formData: FormData, prefix: string): Counts | null | "BAD_COUNT" {
  const counts: Record<string, number> = {};
  let filled = false;
  for (const denomination of DENOMINATIONS) {
    const parsed = parseCountInput(text(formData, `${prefix}${denomination}`, 12));
    if (parsed === undefined) return "BAD_COUNT";
    if (parsed === null) continue;
    filled = true;
    if (parsed > 0) counts[String(denomination)] = parsed;
  }
  return filled ? normaliseCounts(counts) : null;
}

// -----------------------------------------------------------------------------
// Aanvragen
// -----------------------------------------------------------------------------

type RequestFields = {
  date: Date;
  startsAt: Date;
  endsAt: Date;
  workingYear: number;
  activity: string;
  /** `null` voor een jaarwerking: die staat op geen post. */
  groupId: string | null;
  postLabel: string;
  responsibleName: string;
  wantsBancontact: boolean;
  wantsPayconiq: boolean;
  comment: string | null;
  startCounts: Counts;
};

/**
 * De velden van de aanvraag, gedeeld door aanvragen en aanpassen. Verwachte
 * invoerfouten komen terug als code, zodat het formulier een rode toast toont.
 */
async function readRequest(
  formData: FormData,
  access: CashRegisterAccess,
  current?: { groupId: string | null; startCounts: unknown },
): Promise<RequestFields | { error: string }> {
  const date = parseDateInput(text(formData, "date", 10));
  if (!date) return { error: "BAD_DATE" };
  const startTime = text(formData, "startTime", 5);
  const endTime = text(formData, "endTime", 5);
  if (!startTime || !endTime) return { error: "MISSING_TIME" };
  // Enkel bij een activiteit over meerdere dagen (de onthaaldagen): dan staat
  // het einduur op deze laatste dag in plaats van op `date`.
  const endDateText = text(formData, "endDate", 10);
  const endDate = endDateText ? parseDateInput(endDateText) : null;
  if (endDateText && !endDate) return { error: "BAD_DATE" };
  if (endDate && endDate < date) return { error: "BAD_END_DATE" };
  const interval = activityInterval(date, startTime, endTime, endDate);
  if (!interval) return { error: "BAD_TIME" };

  const activity = text(formData, "activity", 120);
  const responsibleName = text(formData, "responsibleName", 120);
  if (!activity || !responsibleName) return { error: "MISSING_FIELD" };

  const groupId = text(formData, "groupId", 60);
  let post: { groupId: string | null; postLabel: string };
  if (groupId === YEARLY_EVENT_CHOICE) {
    // Een jaarwerking is van verschillende posten samen en staat op geen post.
    post = { groupId: null, postLabel: YEARLY_EVENT_LABEL };
  } else {
    const group = groupId
      ? await prisma.group.findUnique({
          where: { id: groupId },
          select: { id: true, nameNl: true, active: true },
        })
      : null;
    // Een gedeactiveerde post kies je niet meer, behalve je eigen of de post waar
    // de kassa al op stond.
    const allowedInactive =
      group && (access.postIds.includes(group.id) || current?.groupId === group.id);
    if (!group || (!group.active && !allowedInactive)) return { error: "BAD_POST" };
    post = { groupId: group.id, postLabel: group.nameNl };
  }

  // De startkassa. Een post duidt aan wat ze nodig heeft (`pick`) en krijgt het
  // standaardaantal; enkel Beheer telt ze per coupure (`count`). Bij `keep`
  // staat ze elders op het scherm, in het aanvaardformulier, en blijft ze hier
  // zoals ze was.
  const currentCounts = normaliseCounts(current?.startCounts);
  const mode = text(formData, "startMode", 10);
  let startCounts: Counts;
  if (mode === "keep" && current) {
    startCounts = currentCounts;
  } else if (mode === "count" && access.canManage) {
    const counts = readCounts(formData, "start_");
    if (counts === "BAD_COUNT") return { error: "BAD_COUNT" };
    startCounts = counts ?? {};
  } else {
    const picks = formData
      .getAll("startPick")
      .map(parsePick)
      .filter((denomination): denomination is Denomination => denomination !== null);
    startCounts = startCountsFromPicks(picks, currentCounts);
  }

  return {
    date,
    startsAt: interval.start,
    endsAt: interval.end,
    workingYear: workingYearOf(date),
    activity,
    ...post,
    responsibleName,
    wantsBancontact: formData.get("wantsBancontact") === "on",
    wantsPayconiq: formData.get("wantsPayconiq") === "on",
    comment: text(formData, "comment", 2000) || null,
    startCounts,
  };
}

export async function requestCashRegisterAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireCashRegisterAccess();
  const fields = await readRequest(formData, access);
  if ("error" in fields) return saveError(fields.error);

  // De waarde van een bon wordt hier vastgeklikt; zie `CashRegister`.
  const config = await getCashRegisterConfig();
  const created = await prisma.cashRegister.create({
    data: {
      ...fields,
      startCounts: fields.startCounts,
      requestedById: access.session.user.id,
      shiftVoucherValueCents: config.shiftVoucherValueCents,
      elixirVoucherValueCents: config.elixirVoucherValueCents,
    },
    select: { id: true },
  });

  await logAudit({
    action: "create",
    entity: "cashRegister",
    entityId: created.id,
    target: `${fields.activity} (${fields.postLabel})`,
    summary: "kassa aangevraagd",
  });
  revalidateCashRegisters(created.id);
  return saveOk();
}

const REQUEST_LABELS: Record<string, string> = {
  date: "datum",
  startsAt: "uren",
  endsAt: "uren",
  activity: "activiteit",
  groupId: "post",
  responsibleName: "verantwoordelijke",
  wantsBancontact: "Bancontact",
  wantsPayconiq: "Payconiq",
  comment: "opmerking",
  startCounts: "startkassa",
};

export async function updateCashRegisterRequestAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireCashRegisterAccess();
  const id = text(formData, "id", 60);
  const register = await prisma.cashRegister.findUnique({
    where: { id },
    include: { payments: { select: { method: true, terminal: true } } },
  });
  if (!register) return saveError("NOT_FOUND");
  if (!canEditRequest(access, register)) {
    return saveError(register.status === "REQUESTED" ? "FORBIDDEN" : "LOCKED");
  }

  const fields = await readRequest(formData, access, register);
  if ("error" in fields) return saveError(fields.error);

  // Andere uren of een andere dag mogen een gekozen toestel niet stil dubbel
  // uitlenen.
  const conflict = await terminalConflict(id, { start: fields.startsAt, end: fields.endsAt }, register.payments);
  if (conflict) return saveError("TERMINAL_BUSY", `Niet opgeslagen: ${conflict}.`);

  // Voor de post voorwaardelijk op de status: aanvaardt Beheer net terwijl de
  // post opslaat, dan gaat de wijziging niet stil over de aanvaarde kassa heen.
  const updated = await prisma.cashRegister.updateMany({
    where: access.canManage ? { id } : { id, status: "REQUESTED" },
    data: fields,
  });
  if (updated.count === 0) return saveError("LOCKED");

  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${fields.activity} (${fields.postLabel})`,
    summary: describeChanges(
      { ...register, startCounts: JSON.stringify(normaliseCounts(register.startCounts)) },
      { ...fields, startCounts: JSON.stringify(fields.startCounts) },
      REQUEST_LABELS,
    ),
  });
  // Andere uren of een andere dag verschuiven het venster van een aanvaarde kassa.
  if (register.status !== "REQUESTED") await rematchIncome();
  revalidateCashRegisters(id);
  return saveOk();
}

/**
 * Intrekken of verwijderen. De aanvrager kan dat zolang Beheer niet aanvaardde,
 * Beheer altijd. Het detail bestaat daarna niet meer, dus de action stuurt door
 * naar de lijst; die navigatie is de bevestiging.
 */
export async function deleteCashRegisterAction(formData: FormData): Promise<SaveState> {
  const access = await requireCashRegisterAccess();
  const id = text(formData, "id", 60);
  const register = await prisma.cashRegister.findUnique({
    where: { id },
    select: { id: true, activity: true, postLabel: true, status: true, groupId: true, requestedById: true },
  });
  if (!register) return saveError("NOT_FOUND");
  if (!canEditRequest(access, register)) return saveError("LOCKED");

  // Voor de post voorwaardelijk op de status, net als bij aanpassen: aanvaardt
  // Beheer net terwijl de post intrekt, dan verdwijnt er geen aanvaarde kassa
  // waarover de mail al vertrokken is.
  const deleted = await prisma.cashRegister.deleteMany({
    where: access.canManage ? { id } : { id, status: "REQUESTED" },
  });
  if (deleted.count === 0) return saveError("LOCKED");
  await logAudit({
    action: "delete",
    entity: "cashRegister",
    entityId: id,
    target: `${register.activity} (${register.postLabel})`,
    summary: `verwijderd in status ${statusLabel(register.status, true).toLowerCase()}`,
  });
  // Wat van deze kassa zijn code kreeg, koppelt opnieuw: bij een gedeeld toestel
  // naar de kassa ervoor, anders naar de standaardcode of Na te kijken.
  if (register.status !== "REQUESTED") await rematchIncome();
  revalidateCashRegisters();

  const base = formData.get("locale") === "en" ? "/en" : "";
  redirect(`${base}/admin/kassas${access.canManage ? "" : "/mijn"}`);
}

// -----------------------------------------------------------------------------
// Beheer: aanvaarden en status
// -----------------------------------------------------------------------------

async function requireManager(): Promise<CashRegisterAccess | null> {
  const access = await requireCashRegisterAccess();
  return access.canManage ? access : null;
}

/**
 * Aanvaarden: Beheer stelt de startkassa bij, kiest het Bancontact-bakje en de
 * Payconiq-rekening voor wat de post vroeg, en de aanvrager krijgt een mail om
 * zelf een ophaalmoment af te spreken. Alles in één formulier, want zo beslist
 * Beheer het ook: wat er in de kassa gaat en wat er mee gaat, op het moment dat
 * ze de aanvraag bekijken.
 *
 * Een toestel dat op dat moment al op een andere kassa staat, kan niet: dan
 * zou hetzelfde bakje op twee plaatsen tegelijk moeten liggen. De aanvaarding
 * gaat altijd door; lukt de mail niet, dan zegt de toast dat, zodat Beheer het
 * de aanvrager zelf laat weten.
 */
export async function acceptCashRegisterAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const current = await prisma.cashRegister.findUnique({
    where: { id },
    select: { status: true, date: true, startsAt: true, endsAt: true, wantsBancontact: true, wantsPayconiq: true },
  });
  if (!current) return saveError("NOT_FOUND");
  if (current.status !== "REQUESTED") return saveError("ALREADY_ACCEPTED");

  // `null` = elk veld leeg: dan blijft de startkassa zoals de post ze vroeg.
  const startCounts = readCounts(formData, "start_");
  if (startCounts === "BAD_COUNT") return saveError("BAD_COUNT");

  const config = await getCashRegisterConfig();
  const devices: Array<{ method: PaymentMethod; wanted: boolean; field: string; names: string[] }> = [
    { method: "BANCONTACT", wanted: current.wantsBancontact, field: "bancontactTerminal", names: config.bancontactTerminals },
    { method: "PAYCONIQ", wanted: current.wantsPayconiq, field: "payconiqAccount", names: config.payconiqAccounts },
  ];
  const chosen: TerminalChoice[] = [];
  for (const device of devices) {
    if (!device.wanted) continue;
    const terminal = text(formData, device.field, 60);
    if (!terminal) return saveError("MISSING_TERMINAL");
    if (!device.names.includes(terminal)) return saveError("BAD_TERMINAL");
    chosen.push({ method: device.method, terminal });
  }
  const conflict = await terminalConflict(id, registerInterval(current), chosen);
  if (conflict) return saveError("TERMINAL_BUSY", `Niet aanvaard: ${conflict}.`);
  // De code voor de online inkomsten: Beheer kiest ze hier, de post niet.
  const code = await readAccountingCodeField(formData, "revenue");
  if (code === "missing") return saveError("CODE_NOT_FOUND");
  if (code === "wrong-kind") return saveError("REVENUE_CODE_REQUIRED");

  // Voorwaardelijk op de status: twee beheerders die tegelijk klikken, sturen
  // samen één mail en zetten de toestellen er één keer op.
  const accepted = await prisma.$transaction(async (tx) => {
    const updated = await tx.cashRegister.updateMany({
      where: { id, status: "REQUESTED" },
      data: {
        status: "TO_MAKE",
        acceptedAt: new Date(),
        acceptedById: access.session.user.id,
        accountingCodeId: code?.id ?? null,
        ...(startCounts ? { startCounts } : {}),
      },
    });
    if (updated.count === 0) return false;
    // Een toestel is een betaalregel zonder bedrag tot er geteld wordt; zo staat
    // het meteen klaar in de telling.
    await tx.cashRegisterPayment.createMany({
      data: chosen.map((choice, index) => ({ ...choice, registerId: id, amountCents: null, sortOrder: index })),
    });
    return true;
  });
  if (!accepted) return saveError("ALREADY_ACCEPTED");

  const register = await prisma.cashRegister.findUniqueOrThrow({
    where: { id },
    include: {
      payments: { orderBy: { sortOrder: "asc" }, select: { method: true, terminal: true } },
      group: { select: { code: true, type: true } },
      requestedBy: {
        select: {
          name: true,
          firstName: true,
          lastName: true,
          email: true,
          personalEmail: true,
          emailPreference: true,
          googleEmail: true,
          locale: true,
        },
      },
    },
  });
  const target = `${register.activity} (${register.postLabel})`;
  const namesOf = (method: PaymentMethod) =>
    register.payments.filter((payment) => payment.method === method).map((payment) => payment.terminal);

  let detail: string;
  const requester = register.requestedBy;
  if (!requester) {
    detail = "Aanvaard. De aanvrager heeft geen account meer, dus er vertrok geen mail.";
  } else {
    const locale = requester.locale === "EN" ? "en" : "nl";
    const mail = cashRegisterAcceptedMail({
      locale,
      name: requester.firstName?.trim() || requester.name,
      activity: register.activity,
      date: register.date,
      startsAt: register.startsAt,
      endsAt: register.endsAt,
      postLabel: register.postLabel,
      responsibleName: register.responsibleName,
      startCounts: normaliseCounts(register.startCounts),
      wantsBancontact: register.wantsBancontact,
      wantsPayconiq: register.wantsPayconiq,
      bancontactTerminals: namesOf("BANCONTACT"),
      payconiqAccounts: namesOf("PAYCONIQ"),
      contactEmail: config.contactEmail,
      url: `${siteBaseUrl()}${locale === "en" ? "/en" : ""}/admin/kassas/${register.id}`,
    });
    const to = cashRegisterMailTo(requester, register.group);
    const result = await deliverWebsiteMail(
      { to, subject: mail.subject, text: mail.text, html: mail.html, replyTo: config.contactEmail },
      { source: "cashRegisters" },
    );
    if (result.status === "sent" || result.status === "partial") {
      await prisma.cashRegister.update({ where: { id }, data: { acceptedMailSentAt: new Date() } });
      detail = `Aanvaard. ${requester.name} kreeg een mail op ${to} om een ophaalmoment af te spreken.`;
    } else if (result.status === "simulated") {
      detail = "Aanvaard. Er is hier geen mailserver, dus de mail staat enkel in de serverlog.";
    } else {
      detail = `Aanvaard, maar de mail naar ${to} kon niet vertrekken. Laat het ${requester.name} zelf weten.`;
    }
  }

  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target,
    summary:
      (chosen.length
        ? `aanvaard, met ${chosen.map((choice) => `${choice.method === "BANCONTACT" ? "Bancontact" : "Payconiq"} ${choice.terminal}`).join(" en ")}`
        : "aanvaard") + (code ? `, code ${code.label}` : ""),
  });
  if (chosen.length) await rematchIncome();
  revalidateCashRegisters(id);
  return saveOk(detail);
}

/**
 * De boekhoudcode van een aanvaarde kassa wijzigen, of weghalen. Wat er op haar
 * toestellen binnenkwam, koppelt daarna opnieuw (regel 4).
 */
export async function setCashRegisterCodeAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const register = await prisma.cashRegister.findUnique({
    where: { id },
    select: { status: true, activity: true, postLabel: true },
  });
  if (!register) return saveError("NOT_FOUND");
  if (register.status === "REQUESTED") return saveError("NOT_ACCEPTED");
  const code = await readAccountingCodeField(formData, "revenue");
  if (code === "missing") return saveError("CODE_NOT_FOUND");
  if (code === "wrong-kind") return saveError("REVENUE_CODE_REQUIRED");

  await prisma.cashRegister.update({ where: { id }, data: { accountingCodeId: code?.id ?? null } });
  const changed = await rematchIncome();
  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${register.activity} (${register.postLabel})`,
    summary: code ? `boekhoudcode ${code.label}` : "geen boekhoudcode",
  });
  revalidateCashRegisters(id);
  return saveOk(
    changed
      ? `Opgeslagen; ${changed} ${changed === 1 ? "transactie" : "transacties"} van de online inkomsten opnieuw gekoppeld.`
      : undefined,
  );
}

/**
 * De status met de hand zetten, zoals de keuzelijst in het rekenblad. Enkel na
 * de aanvaarding: van "aangevraagd" naar verder gaat via aanvaarden, anders
 * vertrekt er geen mail. Terug naar "aangevraagd" kan om dezelfde reden niet.
 *
 * "Kasboek" kies je enkel met de hand voor een kassa van voor de startdag van
 * het kasboek; daarna zet de site het zelf zodra een doorgegeven kassa geteld
 * is en een code heeft (`shownCashRegisterStatus`, Dopl WEBSITE-102).
 */
export async function setCashRegisterStatusAction(formData: FormData): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const status = text(formData, "status", 20);
  if (!isCashRegisterStatus(status) || status === "REQUESTED") return saveError("BAD_STATUS");

  const register = await prisma.cashRegister.findUnique({
    where: { id },
    select: { status: true, activity: true, postLabel: true, date: true },
  });
  if (!register) return saveError("NOT_FOUND");
  if (register.status === "REQUESTED") return saveError("NOT_ACCEPTED");
  if (status === "BOOKED" && register.status !== "BOOKED" && bookedIsAutomatic(register, await getCashBookStartDate())) {
    return saveError("BOOKED_AUTOMATIC");
  }
  if (register.status === status) return saveOk();

  await prisma.cashRegister.update({ where: { id }, data: { status } });
  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${register.activity} (${register.postLabel})`,
    summary: `status ${statusLabel(register.status, true).toLowerCase()} → ${statusLabel(status, true).toLowerCase()}`,
  });
  revalidateCashRegisters(id);
  return saveOk(`Status op ${statusLabel(status, true).toLowerCase()} gezet.`);
}

// -----------------------------------------------------------------------------
// Beheer: tellen
// -----------------------------------------------------------------------------

/**
 * Wat er na het evenement binnenkwam: de eindkassa per coupure, de bonnen, de
 * Bancontact-bakjes en Payconiq-rekeningen met hun bedrag, de gekoppelde
 * ticketverkoop en een opmerking. Alles in één formulier, want zo wordt het ook
 * geteld: aan één tafel, met de kassa en de terminals ernaast.
 */
export async function saveCashRegisterCountAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const register = await prisma.cashRegister.findUnique({
    where: { id },
    include: { payments: { select: { terminal: true } } },
  });
  if (!register) return saveError("NOT_FOUND");

  const endCounts = readCounts(formData, "end_");
  if (endCounts === "BAD_COUNT") return saveError("BAD_COUNT");
  const shiftVouchers = parseCountInput(text(formData, "shiftVouchers", 12));
  const elixirVouchers = parseCountInput(text(formData, "elixirVouchers", 12));
  if (shiftVouchers === undefined || elixirVouchers === undefined) return saveError("BAD_COUNT");

  // Een bakje moet in de instellingen staan, of al op deze kassa: een bakje dat
  // intussen hernoemd of geschrapt werd, blijft zo gewoon staan.
  const config = await getCashRegisterConfig();
  const known: Record<PaymentMethod, Set<string>> = {
    BANCONTACT: new Set([...config.bancontactTerminals, ...register.payments.map((p) => p.terminal)]),
    PAYCONIQ: new Set([...config.payconiqAccounts, ...register.payments.map((p) => p.terminal)]),
  };
  const methods = texts(formData, "paymentMethod");
  const terminals = texts(formData, "paymentTerminal");
  const amounts = texts(formData, "paymentAmount");
  const payments: Array<{ method: PaymentMethod; terminal: string; amountCents: number | null; sortOrder: number }> = [];
  for (let index = 0; index < methods.length; index++) {
    const method = methods[index];
    const terminal = (terminals[index] ?? "").trim();
    const amountRaw = amounts[index] ?? "";
    if (method !== "BANCONTACT" && method !== "PAYCONIQ") return saveError("BAD_TERMINAL");
    // Een regel zonder bakje en zonder bedrag is een lege regel die bleef staan.
    if (!terminal && !amountRaw.trim()) continue;
    if (!terminal || !known[method].has(terminal)) return saveError("BAD_TERMINAL");
    const amountCents = parseAmountInput(amountRaw);
    if (amountCents === undefined) return saveError("BAD_AMOUNT");
    payments.push({ method, terminal, amountCents, sortOrder: payments.length });
  }
  // Ook een bakje dat pas bij het tellen bijkomt, kan niet al elders liggen.
  const conflict = await terminalConflict(id, registerInterval(register), payments);
  if (conflict) return saveError("TERMINAL_BUSY", `Niet opgeslagen: ${conflict}.`);

  const requestedTickets = [...new Set(texts(formData, "ticketEventId").filter(Boolean))];
  const ticketEvents = requestedTickets.length
    ? await prisma.ticketEvent.findMany({ where: { id: { in: requestedTickets } }, select: { id: true } })
    : [];

  await prisma.$transaction([
    prisma.cashRegister.update({
      where: { id },
      data: {
        endCounts: endCounts ?? Prisma.DbNull,
        shiftVouchers,
        elixirVouchers,
        note: text(formData, "note", 2000) || null,
      },
    }),
    prisma.cashRegisterPayment.deleteMany({ where: { registerId: id } }),
    prisma.cashRegisterPayment.createMany({
      data: payments.map((payment) => ({ ...payment, registerId: id })),
    }),
    prisma.cashRegisterTicketEvent.deleteMany({ where: { registerId: id } }),
    prisma.cashRegisterTicketEvent.createMany({
      data: ticketEvents.map((event) => ({ registerId: id, ticketEventId: event.id })),
    }),
  ]);

  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${register.activity} (${register.postLabel})`,
    summary: "telling bijgewerkt",
  });
  // Bij het tellen kan een bakje of rekening bijkomen of wegvallen.
  await rematchIncome();
  revalidateCashRegisters(id);
  return saveOk();
}

/**
 * De eindkassa doorschuiven naar een volgende kassa: het cash gaat zonder
 * leegmaken naar een volgende activiteit, dus de eindkassa van deze kassa wordt
 * per munt en briefje de startkassa van die andere. Enkel het cash: de bonnen,
 * Bancontact en Payconiq brachten hier op en blijven bij deze kassa.
 *
 * Opnieuw doorschuiven naar dezelfde kassa zet haar startkassa weer gelijk na
 * een rechtgezette telling. Naar een andere kassa verhuist de koppeling; de
 * vorige houdt haar startkassa, want wat daar anders had moeten staan, is niet
 * te kennen.
 */
export async function carryOverCashRegisterAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const targetId = text(formData, "targetId", 60);
  const source = await prisma.cashRegister.findUnique({
    where: { id },
    select: { status: true, date: true, activity: true, postLabel: true, endCounts: true },
  });
  if (!source) return saveError("NOT_FOUND");
  if (source.status === "REQUESTED") return saveError("NOT_ACCEPTED");
  if (source.endCounts === null) return saveError("CARRY_NOT_COUNTED");
  const target =
    targetId && targetId !== id
      ? await prisma.cashRegister.findUnique({
          where: { id: targetId },
          select: {
            id: true,
            date: true,
            activity: true,
            postLabel: true,
            startCounts: true,
            endCounts: true,
            startFromId: true,
          },
        })
      : null;
  if (!target) return saveError("BAD_TARGET");
  // Vooruit in de tijd, en niet naar een kassa die al geteld is: dan verschuift
  // haar resultaat. Behalve als ze al van deze kassa kwam: dan is het net de
  // bedoeling dat haar startkassa de rechtgezette telling volgt.
  if (target.startFromId !== id) {
    if (target.date < source.date) return saveError("BAD_TARGET");
    if (target.endCounts !== null) return saveError("TARGET_COUNTED");
  }

  const startCounts = normaliseCounts(source.endCounts);
  const before = countsTotalCents(normaliseCounts(target.startCounts));
  const after = countsTotalCents(startCounts);
  await prisma.$transaction([
    // Eén kassa ligt op één plaats: een vorige volgende kassa laat ze los.
    prisma.cashRegister.updateMany({
      where: { startFromId: id, id: { not: target.id } },
      data: { startFromId: null },
    }),
    prisma.cashRegister.update({
      where: { id: target.id },
      data: { startCounts, startFromId: id },
    }),
  ]);

  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: target.id,
    target: `${target.activity} (${target.postLabel})`,
    summary: `startkassa ${formatEuro(before)} → ${formatEuro(after)}, eindkassa van ${source.activity} (${formatSpentOn(source.date)})`,
  });
  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${source.activity} (${source.postLabel})`,
    summary: `eindkassa doorgeschoven naar ${target.activity} (${formatSpentOn(target.date)})`,
  });
  revalidateCashRegisters(id);
  revalidateCashRegisters(target.id);
  return saveOk(`De startkassa van ${target.activity} staat nu op ${formatEuro(after)}.`);
}

/**
 * De aanvrager laten weten dat de kassa geteld is. De mail linkt naar de kassa,
 * en daar ziet de post het resultaat pas vanaf "doorgegeven": een kassa die nog
 * niet zo ver staat, schuift daarom mee op. Lukt de mail niet, dan verandert er
 * niets. Opnieuw sturen kan, bijvoorbeeld na een rechtgezette telling.
 */
export async function sendCashRegisterCountedMailAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");
  const id = text(formData, "id", 60);
  const register = await prisma.cashRegister.findUnique({
    where: { id },
    include: {
      payments: { select: { method: true, amountCents: true } },
      ticketEvents: { select: { ticketEventId: true } },
      group: { select: { code: true, type: true } },
      requestedBy: {
        select: {
          name: true,
          firstName: true,
          lastName: true,
          email: true,
          personalEmail: true,
          emailPreference: true,
          googleEmail: true,
          locale: true,
        },
      },
    },
  });
  if (!register) return saveError("NOT_FOUND");
  if (register.status === "REQUESTED") return saveError("NOT_ACCEPTED");
  if (register.endCounts === null) return saveError("NOT_COUNTED");
  const requester = register.requestedBy;
  if (!requester) return saveError("NO_REQUESTER");

  const locale = requester.locale === "EN" ? "en" : "nl";
  const income = await ticketIncomeByEvent(register.ticketEvents.map((link) => link.ticketEventId));
  const mail = cashRegisterCountedMail({
    locale,
    name: requester.firstName?.trim() || requester.name,
    activity: register.activity,
    date: register.date,
    postLabel: register.postLabel,
    result: resultFor(register, income),
    url: `${siteBaseUrl()}${locale === "en" ? "/en" : ""}/admin/kassas/${register.id}`,
  });
  const config = await getCashRegisterConfig();
  const to = cashRegisterMailTo(requester, register.group);
  const delivery = await deliverWebsiteMail(
    { to, subject: mail.subject, text: mail.text, html: mail.html, replyTo: config.contactEmail },
    { source: "cashRegisters" },
  );
  if (delivery.status === "simulated") {
    return saveOk("Er is hier geen mailserver, dus de mail staat enkel in de serverlog. De status bleef staan.");
  }
  if (delivery.status !== "sent" && delivery.status !== "partial") {
    return saveError("MAIL_FAILED", `De mail naar ${to} kon niet vertrekken. Laat het ${requester.name} zelf weten.`);
  }

  const passOn = !resultSharedWithPost(register.status);
  await prisma.cashRegister.update({
    where: { id },
    data: { countedMailSentAt: new Date(), ...(passOn ? { status: "PASSED_ON" as const } : {}) },
  });
  await logAudit({
    action: "update",
    entity: "cashRegister",
    entityId: id,
    target: `${register.activity} (${register.postLabel})`,
    summary: passOn
      ? `mail "geteld" gestuurd, status ${statusLabel(register.status, true).toLowerCase()} → ${statusLabel("PASSED_ON", true).toLowerCase()}`
      : `mail "geteld" gestuurd`,
  });
  revalidateCashRegisters(id);
  return saveOk(`${requester.name} kreeg een mail op ${to}.`);
}

// -----------------------------------------------------------------------------
// Instellingen
// -----------------------------------------------------------------------------

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveCashRegisterConfigAction(
  _prev: SaveState,
  formData: FormData,
): Promise<SaveState> {
  const access = await requireManager();
  if (!access) return saveError("FORBIDDEN");

  const shift = parseAmountInput(text(formData, "shiftVoucherValue", 12));
  const elixir = parseAmountInput(text(formData, "elixirVoucherValue", 12));
  const guido = parseAmountInput(text(formData, "guidoVoucherValue", 12));
  const sandwich = parseAmountInput(text(formData, "sandwichVoucherValue", 12));
  if (shift === undefined || elixir === undefined || guido === undefined || sandwich === undefined) {
    return saveError("BAD_AMOUNT");
  }
  const contactEmail = text(formData, "contactEmail", 200);
  if (!EMAIL_PATTERN.test(contactEmail)) return saveError("BAD_EMAIL");

  const value = {
    bancontactTerminals: cleanTerminalNames(texts(formData, "bancontact")),
    payconiqAccounts: cleanTerminalNames(texts(formData, "payconiq")),
    shiftVoucherValueCents: shift ?? 0,
    elixirVoucherValueCents: elixir ?? 0,
    guidoVoucherValueCents: guido ?? 0,
    sandwichVoucherValueCents: sandwich ?? 0,
    contactEmail,
  };
  await prisma.setting.upsert({
    where: { key: CASH_REGISTER_CONFIG_KEY },
    create: { key: CASH_REGISTER_CONFIG_KEY, value },
    update: { value },
  });

  await logAudit({
    action: "update",
    entity: "cashRegisterSettings",
    target: "Kassa's",
    summary: "instellingen bewaard",
  });
  revalidateCashRegisters();
  return saveOk();
}

// -----------------------------------------------------------------------------
// Vaste kassa's (Cudi, Theokot, Fakbar)
// -----------------------------------------------------------------------------

const KIND_LABELS: Record<PermanentEntryKind, string> = {
  HANDED_OUT: "meegegeven",
  RETURNED: "teruggegeven",
  COUNT: "telling",
};

function revalidatePermanent(id?: string) {
  for (const path of ADMIN_PATHS) {
    revalidatePath(`${path}/vast`);
    // Elke telling van een vaste kassa staat ook in het kasboek.
    revalidatePath(`${path}/kasboek`);
    if (id) revalidatePath(`${path}/vast/${id}`);
  }
}

/**
 * Een regel in het kasboek van een vaste kassa, nieuw of aangepast. Beheer
 * geeft alles in; een post enkel haar eigen tellingen, gedateerd binnen
 * `POST_COUNT_WINDOW_DAYS` (`canEditPermanentEntry`). De soort van een regel
 * verandert niet: een telling die een afgifte had moeten zijn, verwijder je.
 */
export async function savePermanentEntryAction(_prev: SaveState, formData: FormData): Promise<SaveState> {
  const access = await requireCashRegisterAccess();
  const today = brusselsToday();
  const id = text(formData, "id", 60);

  const existing = id
    ? await prisma.permanentCashEntry.findUnique({
        where: { id },
        include: { group: { select: { nameNl: true } } },
      })
    : null;
  if (id && !existing) return saveError("NOT_FOUND");
  if (existing && !canEditPermanentEntry(access, existing, today)) return saveError("FORBIDDEN");

  const kindRaw = existing?.kind ?? text(formData, "kind", 20);
  if (!isPermanentEntryKind(kindRaw)) return saveError("FORBIDDEN");
  const kind: PermanentEntryKind = kindRaw;
  const group = existing
    ? { id: existing.groupId, nameNl: existing.group.nameNl }
    : await prisma.group.findFirst({
        where: { id: text(formData, "groupId", 60), code: { in: [...PERMANENT_POST_CODES] } },
        select: { id: true, nameNl: true },
      });
  if (!group) return saveError("BAD_POST");

  const date = parseDateInput(text(formData, "date", 10));
  if (!date) return saveError("BAD_DATE");
  if (date.getTime() > today.getTime()) return saveError("FUTURE_DATE");
  if (!canEditPermanentEntry(access, { groupId: group.id, kind, date }, today)) {
    return saveError(access.canManage || kind !== "COUNT" ? "FORBIDDEN" : "OUTSIDE_WINDOW");
  }

  // Bonnen zitten in een telling of komen terug; meegeven is enkel wisselgeld.
  const vouchers = {} as VoucherCounts;
  for (const voucher of PERMANENT_VOUCHERS) {
    const field = `${voucher.key}Vouchers` as const;
    const count = kind === "HANDED_OUT" ? 0 : parseCountInput(text(formData, field, 12));
    if (count === undefined) return saveError("BAD_COUNT");
    vouchers[field] = count ?? 0;
  }
  const anyVouchers = PERMANENT_VOUCHERS.some((voucher) => voucherCountOf(vouchers, voucher.key) > 0);

  let cashCents: number;
  let counts: Counts | null = null;
  const read = readCounts(formData, "c_");
  if (read === "BAD_COUNT") return saveError("BAD_COUNT");
  // Alles leeg is geen lege kassa maar een vergeten telling; een lege kassa
  // tel je met een 0. Bij een teruggave mag het wel: die kan enkel bonnen zijn.
  if (kind === "COUNT" && read === null) return saveError("EMPTY_COUNT");
  if (read) {
    counts = read;
    cashCents = countsTotalCents(read);
  } else {
    // Een regel van voor er per coupure ingegeven werd: dat formulier stuurt
    // geen raster maar één bedrag.
    const amount = parseAmountInput(text(formData, "cash", 20));
    if (amount === undefined) return saveError("BAD_AMOUNT");
    cashCents = amount ?? 0;
  }
  const closesRegister = kind === "RETURNED" && formData.get("closesRegister") === "on";
  if (kind !== "COUNT" && cashCents === 0 && !anyVouchers && !closesRegister) {
    return saveError("MISSING_AMOUNT");
  }

  const values = voucherValuesFor(existing, await getCashRegisterConfig());
  const data = {
    date,
    cashCents,
    counts: counts ?? Prisma.DbNull,
    ...vouchers,
    ...values,
    closesRegister,
    note: text(formData, "note", 500) || null,
  };
  const saved = existing
    ? await prisma.permanentCashEntry.update({ where: { id: existing.id }, data })
    : await prisma.permanentCashEntry.create({
        data: {
          ...data,
          groupId: group.id,
          kind,
          createdById: access.session.user.id,
        },
      });

  await logAudit({
    action: existing ? "update" : "create",
    entity: "permanentCashEntry",
    entityId: saved.id,
    target: `${group.nameNl}: ${KIND_LABELS[kind]} ${formatSpentOn(date)}`,
    summary: existing
      ? describeChanges(
          { date: toDateInputValue(existing.date), cashCents: existing.cashCents, note: existing.note },
          { date: toDateInputValue(date), cashCents, note: data.note },
          { date: "datum", cashCents: "bedrag", note: "opmerking" },
        )
      : `${KIND_LABELS[kind]} ingegeven`,
  });
  revalidatePermanent(saved.id);
  return saveOk();
}

export async function deletePermanentEntryAction(formData: FormData): Promise<SaveState> {
  const access = await requireCashRegisterAccess();
  const id = text(formData, "id", 60);
  const entry = await prisma.permanentCashEntry.findUnique({
    where: { id },
    include: { group: { select: { code: true, nameNl: true } } },
  });
  if (!entry) return saveError("NOT_FOUND");
  if (!canEditPermanentEntry(access, entry, brusselsToday())) return saveError("FORBIDDEN");

  await prisma.permanentCashEntry.delete({ where: { id } });
  await logAudit({
    action: "delete",
    entity: "permanentCashEntry",
    entityId: id,
    target: `${entry.group.nameNl}: ${KIND_LABELS[entry.kind]} ${formatSpentOn(entry.date)}`,
    summary: `${KIND_LABELS[entry.kind]} van ${formatEuro(entry.cashCents)} verwijderd`,
  });
  revalidatePermanent();

  const base = formData.get("locale") === "en" ? "/en" : "";
  redirect(`${base}/admin/kassas/vast?post=${postSlug(entry.group.code)}`);
}
