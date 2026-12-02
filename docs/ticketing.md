# Integrated ticketing: architecture & file map

Event-scoped ticket sales for the main web app (`apps/web`): create a ticketed
event, sell tickets to the public, take payment via **Mollie** or **directly via
Bancontact**, issue signed
PDF/QR tickets, refund, and scan at the entrance. This doc is the "where is
everything" map; the README's *Integrated ticketing* section covers operational
setup (env, webhook, SMTP).

## End-to-end flow

1. **Create/publish**: a group LEAD with `tickets.create` (or a superadmin)
   creates an event at `/admin/tickets/new`, adds ≥1 active ticket type with a
   price, then flips status to `PUBLISHED`. Creation auto-grants the creator an
   `OWNER` grant + every member of the owner group a `MANAGER` grant
   (`ALL_MEMBERS`, since December 2026; before that only the leads), and seeds a default
   inventory pool (`GENERAL`) and gate (`MAIN`).
2. **Buy**: a buyer picks tickets at `/tickets/<slug>` -> `POST /api/tickets/checkout`
   reserves inventory and creates a `TicketOrder` (`PENDING_PAYMENT`).
   Zero-cost tickets skip the gateway (provider `free`) but require a logged-in
   account.
   - With **one** enabled payment method, checkout also creates the
     `TicketPayment`, asks the gateway for a checkout URL and redirects there
     (unchanged behaviour).
   - With **more than one**, checkout redirects to the order page instead, which
     renders the method chooser; picking one calls
     `POST /api/tickets/orders/<orderId>/pay` -> `startOrderPayment`.
3. **Pay**: Mollie hosted checkout, or our own Bancontact page. On completion the
   provider calls its webhook, which re-fetches the payment and calls
   `fulfillPaidOrder` -> tickets issued, confirmation mail enqueued in the same
   transaction.
4. **Mail**: the confirmation carries the tickets themselves: one PDF with every
   valid ticket of the order (twice: in colour, and a black-and-white print
   version, see `lib/ticketing/pdf.ts`), one Apple Wallet pass per ticket, and a Google
   Wallet save button per ticket (Google passes can only be links). The link to
   the ticket page stays the primary route; the attachments are the fallback at
   the door. See `docs/design-decisions.md` for the limits and the failure mode.
5. **Ticket**: buyer finds paid orders in the "Mijn VTK" section at
   `/account#mijn-vtk-tickets` and opens an order at
   `/tickets/bestelling/<orderId>`; each ticket renders a QR from a signed,
   PII-free credential.
6. **Scan**: an operator with `SCAN` capability opens `/scan/<eventId>` on a
   phone, scans the QR, and the server validates + marks it used (with duplicate
   detection and reversal).

## Payment provider abstraction

All providers implement one interface; the rest of the system is
provider-agnostic and keys off the `provider` string stored on each row
(`TicketPayment.provider`, `TicketRefund.provider`, `TicketPaymentWebhook.provider`,
which is a plain `String`, so adding/switching a provider needs **no DB migration**).

| Concern | Location |
| --- | --- |
| Gateway interface (`PaymentGateway`) + DTOs | `packages/payments/src/types.ts` |
| Provider factory (`paymentGateway`, `paymentGatewayFor`) | `apps/web/lib/ticketing/payments/index.ts` |
| **Mollie** gateway (raw REST via `fetch`, no SDK) | `packages/payments/src/mollie.ts` |
| **Bancontact** gateway (Bancontact Pro) | `packages/payments/src/bancontact.ts` |
| Mock gateway (local dev only, instant "paid") | `packages/payments/src/mock.ts` |
| Which providers are enabled, and in what order | `enabledPaymentMethods()` in `apps/web/lib/ticketing/config.ts` |
| Which method leads per locale | `apps/web/lib/ticketing/paymentMethods.ts` |
| Starting a payment on an existing order | `startOrderPayment()` in `apps/web/lib/ticketing/orders.ts` |

`configuredPaymentProvider()` returns `mollie`/`bancontact` when
`TICKETING_PAYMENT_PROVIDER` names it, `mock` when unset/`mock` outside
production, and throws in production otherwise. `enabledPaymentMethods()` reads
the comma-separated `TICKETING_PAYMENT_METHODS` and falls back to that single
provider, so leaving it empty keeps the old single-provider behaviour exactly.

### A failed payment is not a failed order

One attempt failing (expired, refused by the bank, cancelled) never ends the
order. Both webhooks and `reconcileTicketPayments` call
`closeFailedPaymentAttempt`, which marks **that attempt** and nothing else. The
order keeps its seats until `reservationExpiresAt`, and only
`releaseExpiredOrders` expires it.

This used to be "expire the order when no other attempt is still open" (and on
Mollie, expire it unconditionally). Two things went wrong with that:

- A Bancontact QR lives two minutes, the reservation thirty-one. Every buyer
  who did not confirm within two minutes lost the whole order and their seat,
  while the payment page promised "je tickets staan nog voor je klaar" and
  offered a new QR. 146 orders died that way in September and October 2026;
  not one buyer ever got a new QR.
- The callback for an **old** attempt could arrive while the buyer was starting
  a new one, before its row existed. The webhook saw no open attempt and expired
  the order; the new QR stayed payable at the provider, the buyer paid it, and
  got no ticket (order VTK-26-DCE77A9579, 8 October 2026).

The trade-off is that an abandoned order holds its seats for the full
reservation window instead of two minutes. See `docs/design-decisions.md`.

The order page is the way back to a new attempt. With more than one payment
method it always shows the choice; with a single method (`variant: "single"`)
it shows that one method as a button once no attempt is open any more
(`paymentOpen` on the order, polled with the status). Without that exception a
Mollie-only buyer who cancelled on the Mollie page sat on "We verwerken je
betaling" for half an hour, seats held and no button.

### Expiring an order closes the provider side first

`releaseExpiredOrders` runs every open payment of an expired reservation
through `closeLivePayments` (ask the provider, cancel what is still open,
fulfil what turned out to be paid) and only then calls `expirePendingOrder`.
`expirePendingOrder` only closes our own rows; called first, it would leave a
QR or a Mollie checkout payable for an order that no longer exists. When a
buyer is confirming in their app at that moment, the order waits a round; a
Mollie payment on `pending` can keep it waiting longer than a Bancontact QR.
The payments are read again per order right before closing, not taken from the
batch query: a hundred orders with a few provider calls each make that list
seconds old, and a payment started just before the deadline would be missing.

A checkout the provider calls paid is only fulfilled when the provider also
reports an amount and a currency that match the order
(`succeededCheckoutMatches`, the same check `reconcileTicketPayments` uses).
Otherwise the order stays as it is and the mismatch is logged. Passing the
order total as the paid amount would make the amount check in
`fulfillPaidOrder` compare the order with itself.

### A payment that lands after the order expired

`fulfillPaidOrder` no longer refuses a payment for an `EXPIRED` or
`PAYMENT_FAILED` order. It takes the seats again with the same conditional
UPDATE as a checkout and issues the tickets. When there is no room (or the
event is over or cancelled, or the order was already paid by another attempt),
the transaction rolls back and the payment is recorded apart: `SUCCEEDED` with
`setAside` `NEEDS_REFUND`, a `PAYMENT_NEEDS_REFUND` audit row, and a Sentry
alert. `setAside` is its own column on purpose: `providerStatus` keeps saying
what the provider reported (`paid`), and nothing that writes that field can
make a set-aside payment yield tickets again. The refund itself is manual. Before this, such a payment failed
with `ORDER_NOT_PAYABLE` on every retry and nobody knew.

- The orders page of the event (`/admin/tickets/<id>/bestellingen`) shows a
  notice at the top while such a payment waits, a "Terug te betalen" badge on
  the order and a filter with the same name. After refunding by hand, someone
  with the `REFUND` capability marks it there: `setAside` becomes
  `REFUNDED_MANUALLY` and the audit log gets `PAYMENT_REFUNDED_MANUALLY`.
- A payment that is set aside (`setAside` is not null, see
  `lib/ticketing/paymentFlags.ts`) never yields tickets again. Mollie reports a
  refund with the payment status still `paid`, so without that check the
  refund itself re-ran the fulfilment and issued tickets once a seat had freed
  up.
- `requestTicketRefund` refunds from the payment that paid for the tickets and
  skips a payment that is set aside, even though that one succeeded later. The
  order export does the same for its payment columns and lists set-aside
  payments in a column of their own, so every line of a payout still has a row.
- A second payment on a paid order finds its attempt the same way a normal
  payment does, including an attempt whose checkout id we never managed to
  save. When that attempt already carries another successful payment, the new
  one is not written over it but raises the same Sentry alert.

### Checkout and order transitions do not run SERIALIZABLE

Every checkout of an event updates the same row (the pool counter). Under
SERIALIZABLE only one of two concurrent buyers may change it; the other gets
`could not serialize access due to concurrent update`. At the opening of the
Eersteplaatscantus (8 October 2026, 240 seats) about 1,200 checkouts failed
that way in five minutes while seats were left, and payment confirmations
failed with them.

- **Checkout** (`withReservationTransaction`) runs READ COMMITTED. The
  conditional UPDATE in `reserveInventory` is the guard against overselling:
  the second buyer waits for the row and Postgres re-evaluates the WHERE
  against the new counts. The other checks (open reservations, honorary ticket,
  free tickets per buyer) sit behind a per-buyer advisory lock. The pool UPDATE
  is the last statement before the commit, so the row is held as briefly as
  possible.
- **Free tickets per buyer count order lines, not tickets.** A free order gets
  its tickets in a second transaction, after the per-buyer lock is released.
  Counting tickets let a second concurrent free order of the same buyer
  through: three simultaneous orders of two tickets against a maximum of two
  issued four.
- **Order transitions** (fulfil, expire, fail; `withOrderLock`) run READ
  COMMITTED with `SELECT ... FOR UPDATE` on the order as their first statement:
  two transitions of one order never interleave, and the second reads the
  status the first left behind.
- Both wait up to 10 s for a connection and may run 15 s, instead of Prisma's
  2 s and 5 s. A checkout that still fails on contention answers `503 BUSY`
  ("het is heel druk, probeer meteen opnieuw") instead of a generic failure.
  That covers a pool timeout outside the transaction too (`P2024`, on the
  event or buyer lookup before it), not only inside it (`P2028`). The web shop
  and the app both show that message for `BUSY`. Starting a payment on an
  existing order (`/api/tickets/orders/<id>/pay`) answers `BUSY` too, instead
  of "deze betaalmethode werkt nu niet", which sent buyers to the other method
  while both worked.
- **Only until the reservation commits.** After that the order exists and holds
  seats, so "your order did not go through" would be false. A busy database
  while creating the payment sends the buyer to their order page instead, with
  the access cookie, where they start the payment again. A free order has no
  payment to finish later; it is released straight away and then does answer
  `BUSY`.
- `test/integration/ticketing-rush.integration.ts` fires 300 checkouts at 240
  seats: exactly 240 sell and 60 get `SOLD_OUT`. On the SERIALIZABLE version,
  227 of the 300 failed. `ticketing-payments.integration.ts` covers the payment
  side, including a replay of VTK-26-DCE77A9579 and fulfil racing expiry.

### Nothing fails silently

A checkout the provider refuses definitively (any 4xx except 429) used to reach
the buyer as "de betaalpagina is tijdelijk niet bereikbaar" with **nothing** in
the logs: only the retryable branch logged. `createAndPersistCheckout` now logs
the refusal with provider, attempt and the provider's own error, and a checkout
asking for a method the server does not have enabled logs that too. If a buyer
reports a failing payment, there is a log line.

### Only one live checkout per order

`startOrderPayment` closes every still-open checkout of the order before it
creates a new one, asking the provider rather than trusting our own row. If that
close reveals the order was just paid, it fulfils and refuses to start a second
payment; if the provider still reports `PENDING` after a cancel attempt, it gives
up rather than guessing. Without this, a buyer who opens Bancontact, returns, and
then picks Mollie can pay twice.

It never cancels a payment the buyer already opened (`inProgress` on the
gateway status: Bancontact `IDENTIFIED` or `AUTHORIZED`, Mollie `pending`).
Cancelling that one showed the buyer "payment failed" in their app; it happened
61 times in September and October 2026. `startOrderPayment` answers
`PAYMENT_IN_PROGRESS` instead, and the order page leads back to the open QR.

Each attempt gets its own number (`TicketPayment` count + 1), which feeds both the
idempotency key (`<orderId>:<attempt>`) and the gateway's `attempt`. A fixed key
would collide on `@@unique([provider, idempotencyKey])` and make the provider
silently hand back the first checkout.

### The two logs are append-only, with three exceptions

`TicketScanLog` and `TicketAuditLog` are append-only, enforced by a database
trigger and not by discipline in the code. What a row says (which action, on
which event, when, with which result) can never be changed or rewritten, and a
row of an event that ever had an order can never be deleted.

Three paths are allowed, and they are the only ones:

- **Erasing an account** (`lib/privacy/account.ts`) nulls `actorUserId` and
  `ipAddress` and replaces `metadata` with `{ "purged": true }` on the audit log,
  and nulls `scannerUserId`, `deviceId` and `gateId` on the scan log.
- **Retention** (`lib/privacy/retention.ts`) does the same to `ipAddress` and
  `metadata` once a row is older than `PRIVACY_RAW_PAYLOAD_DAYS`.
- **Deleting a ticket event that never had a single order**
  (`deleteTicketEventAction`) takes its audit log and scan lines with it. The
  trigger checks that itself: it counts the orders of the event, so this is not a
  promise the calling code has to keep.

Every scrub only goes one way, towards empty: `metadata` can only become the
purge marker, never other content, or the log would be rewritable through a
detour. The trigger used to allow `actorUserId` only, which quietly broke all
three paths; an account with one ticket audit row could not be erased at all.
`test/integration/ticketing-db.integration.ts` holds both sides of this.

### Mollie specifics

- **Payments API** (single amount for the order total, EUR). Mollie amounts are
  decimal strings (`"10.00"`); `mollie.ts` converts to/from integer cents.
- A Mollie payment id (`tr_...`) is **both** the checkout handle and the payment
  reference, so `providerCheckoutId` and `providerPaymentId` hold the same value.
- **Webhook** `apps/web/app/api/tickets/mollie/webhook/route.ts`: Mollie posts
  only `id=tr_...` (form-encoded), no signature. The route **re-fetches** the
  payment from Mollie (`?embed=refunds`) and applies the authoritative state.
  Dedup key = `id:status:amountRefunded` (Mollie has no event id), so genuine
  transitions (paid, then a refund) each get their own webhook row.
- Webhook URL is derived from `TICKETING_PUBLIC_URL` and auto-omitted for
  localhost (Mollie rejects non-public URLs); reconciliation is the fallback.
- Refunds are nested under a payment, so `getRefundStatus` takes
  `{ refundId, paymentId }` (not just a refund id like a top-level refund).
- Definitive (non-retryable) errors = any Mollie 4xx except 429.

### Bancontact specifics

This is **Bancontact Pro**, a direct merchant contract, not Bancontact through a
PSP. Bancontact Company is a scheme rather than an acquirer, so the card flow
still needs a PSP; what this gateway offers is the app payment.

**Names changed in 2026 and the old ones are still everywhere.** What used to be
"Payconiq by Bancontact" is now **Bancontact Pay** (the buyer's app) and
**Bancontact Pro** (the merchant solution we integrate with); the company is
**Bancontact Company** as of spring 2026.

**The API moved with the rebrand, and that is a trap.** It is
`https://merchant.api.bancontact.net` (preprod:
`https://merchant.api.preprod.bancontact.net`), documented on
docs.bancontactpro.com. The old `api.payconiq.com` is still up and still
answers, but it does not know Bancontact Pro keys: it returns `401 UNAUTHORIZED`
with **the same body as a request carrying no key at all**, so a perfectly good
key on the old host is indistinguishable from an invalid key. developer.payconiq.com
still documents that old host and an older version of the schema; do not use it as
the reference. `npm run check:bancontact` tries every candidate host with and
without the key and says which one accepts it.

- **No hosted checkout page.** The provider returns a deeplink plus a QR, so we
  host the page: `CheckoutResult.url` points at
  `/tickets/bestelling/<orderId>/bancontact` and the deeplink is stored in
  `TicketPayment.providerDeeplink`. The QR is drawn from that deeplink by
  `/api/tickets/orders/<orderId>/bancontact/qr`, using the same generator as the
  ticket QR, so the page does not depend on an external image host.
- **`POST /v3/payments`** takes `amount` (the only mandatory one), `currency`,
  `description`, `reference`, `bulkId`, `callbackUrl`, `identifyCallbackUrl` and
  `returnUrl`. We send all but `identifyCallbackUrl`, and `bulkId` only when the
  sale has an accounting code (see "Boekhoudcodes"). There is **no
  field for the payee name**: the "Ticketsysteem test" a buyer saw on their
  statement is the name of the payment profile at Bancontact, and changes there,
  not in code (`shopName` exists, but only on `/v3/payments/pos`). `returnUrl` exists but only matters for the
  provider's own checkout page (`_links.checkout`); a buyer paying in the app
  never passes it, which is why our page polls the order status.
- Amounts are **integer cents**, unlike Mollie's decimal strings. There is
  deliberately **no ceiling** in the gateway: the old payconiq schema said 999999
  cents, but this API accepts more (measured with a EUR 10 000 payment, then
  cancelled), and a hard-coded cap would block an order the provider would take.
  `description` is capped at 140 characters and `reference` at 35; only the first
  35 of the description are guaranteed to reach the bank statement, which is
  where the mistaken single 35 for both came from.
- **What the statement shows** is one line of at most 140 characters, e.g.
  `txufk... 01a0f756... PQ q1doZ9 70010010001 12 Urencantus - 1 ticket`. The
  first three blocks (a transfer id, the Bancontact payment id, the payment code
  after "PQ") are added by the bank and Bancontact and cannot be removed; then
  come our `reference` and `description`, and whatever passes 140 is cut. So
  `reference` is the accounting code (the order number when there is none) and
  the description puts the event name before the ticket count. To find an order
  from a statement line, search the orders for the Bancontact payment id (the
  second block); it is stored as `TicketPayment.providerPaymentId`.
- **Every URL in the request must be `https`.** An `http` address is not a
  half-working callback but a 400 on the whole payment
  (`FIELD_IS_INVALID: Field returnUrl is invalid`), so the gateway drops both
  `returnUrl` and `callbackUrl` when they are not https. Without that, Bancontact
  cannot be tried out on a laptop at all, since everything there is
  `http://localhost`. Reconciliation is then the only way a payment comes back.
- Provider errors carry `code` (`FIELD_IS_INVALID`, `ACCESS_DENIED`,
  `MERCHANT_PROFILE_NOT_FOUND`, ...) and a `traceId`, and `BancontactApiError`
  puts both in its message: that is what their support asks for. A non-JSON body
  (a proxy, a WAF, a wrong `BANCONTACT_API_BASE`) becomes the same error and not
  a `SyntaxError`, which the routes above would report to the buyer as
  `INVALID_JSON`.
- **Webhook** `apps/web/app/api/tickets/bancontact/webhook/route.ts`: same
  posture as Mollie, the callback body is never trusted and the payment is
  re-fetched. Two differences: the provider does **not** carry our order id (only
  a reference), so the order is resolved through our own `TicketPayment` row by
  `providerCheckoutId`, and amount plus currency are checked against that row
  before anything is issued. A failure only closes that attempt, never the
  order (see "A failed payment is not a failed order").
- **Refunds are off by default.** `BANCONTACT_REFUNDS_ENABLED=true` enables the
  API path; otherwise `refund()` throws `BancontactRefundUnsupportedError` without
  sending a request, and the refund is handled manually by bank transfer. Refund
  reconciliation therefore stays Mollie-only; payment reconciliation covers both.
- **A payment expires long before the reservation does** (two minutes on our
  contract, against 31 minutes of held tickets). `createCheckout` returns the
  provider's own `expiresAt` and it is stored on `TicketPayment.expiresAt`, which
  for Bancontact therefore means *this attempt*, not the reservation. The payment
  page uses it: once it passes, the dead QR is replaced by a "new QR code" button
  that starts a fresh attempt through `startOrderPayment`. See
  `docs/design-decisions.md` for why that is a button and not automatic.
- **A 401 is configuration, not a failing payment.** In practice it is the host
  (see above) or a key without the `MERCHANT_PAYMENT` authority for this payment
  profile; the docs spell out that the key must carry
  `authority: MERCHANT_PAYMENT` and `resource: PAYMENTPROFILE:{profileId}`. The
  gateway logs that case explicitly instead of letting it read as a payment
  problem. `BANCONTACT_API_BASE` takes the host only: a pasted `.../v3/payments`
  is stripped (with a warning), because that double version prefix also comes
  back as a 401.
- **Verify against your own contract before going live**: endpoint version, field
  names and status values depend on the product in the merchant contract.
  Everything provider-specific sits in `packages/payments/src/bancontact.ts`.

## Transferring a ticket

A ticket holder can hand a ticket to another account from the order page
("Overdragen", `components/ticketing/public/TicketTransfer.tsx`), by entering
that person's r-number. There is deliberately no search. The rules are in
`lib/ticketing/transferRules.ts` (pure, tested in `test/ticketTransfer.test.ts`),
the transaction in `lib/ticketing/transfer.ts` (tested against the database in
`test/integration/ticket-transfer.integration.ts`). Why it works this way:
`docs/design-decisions.md`, "Een ticket overdragen".

- **`Ticket.holderUserId`**: who holds the ticket. Null means the buyer, so every
  ticket from before the feature stays where it was. A transfer back to the
  buyer sets it to null again.
- **What a transfer changes**: the holder, a new `publicCode`, `credentialVersion
  + 1` and a new `credentialHash` (the old QR, PDF, wallet pass, signed app link
  and manual code all stop working), and the attendee name, email and, with
  `cardCheckIn`, the r-number on the order item. The order, its payments and its
  buyer do not change.
- **Who sees what**: `ticketVisibleTo` in the rules file. The buyer (session or
  order link) sees the tickets they kept plus `transferredAway`; a holder sees only
  their ticket, with `viewerRole: "holder"` and without the buyer's email;
  `listTicketsForCurrentUser` (the account page and the app's `/mijn/tickets`)
  includes orders with a ticket you hold and drops an order whose tickets were
  all given away. `resolveAuthorizedTicket` only opens a transferred ticket for
  its holder, a superadmin or a valid signed link.
- **Mail**: `TICKET_TRANSFERRED` in the outbox, `ticketTransferredMail` with only
  that ticket attached, previewed on /admin/it/flows. A resent order
  confirmation leaves transferred tickets out.
- **Audit**: `TICKET_TRANSFERRED` in `TicketAuditLog` (with the previous public
  code), and `TICKET_TRANSFER_REFUSED` for an unknown r-number, which is also
  what the hourly limit counts.

## Apple Wallet

Sinds november 2026 ondertekent de site Apple Wallet-passen zelf
(`lib/ticketing/wallet/apple.ts`), met het Apple Developer-account van VTK:
Team ID `6BNCVFMJA5`, Pass Type ID `pass.be.vtk.tickets` ("VTK Event Tickets").
walletwallet.dev doet sindsdien enkel nog Google Wallet. Waarom er twee wegen
zijn, staat in `docs/design-decisions.md`, "Apple/Google Wallet-tickets".

De pas komt vanzelf op het vergrendelscherm bij aankomst wanneer het event
coördinaten heeft: uit het eigen adres van het event, of anders uit de vaste
locatie met dezelfde naam (/admin/tickets/locaties, `lib/ticketing/venues.ts`).
Zie `docs/design-decisions.md`, "Vaste locaties voor tickets".

- **Het certificaat verloopt elk jaar; het huidige op 28 december 2027.** Daarna
  blijft de knop staan (de configuratie is compleet) en tekent de site nog
  steeds, maar weigert een iPhone de pas. Vernieuw het dus vooraf.
- **De sleutel staat enkel in de `.env` van de server en in de
  wachtwoordkluis**, nooit in de repo of in een image. Lekt ze, dan kan iemand
  passen maken die eruitzien als die van VTK, maar geen geldig ticket: de qr
  draagt een credential met een HMAC over `TICKETING_TOKEN_SECRET`, en de
  scanner weigert al de rest. Trek het certificaat dan in op de pagina van de
  Pass Type ID en maak een nieuw.

Een certificaat maken of vernieuwen:

1. Sleutel en CSR, op de server of op je eigen machine:
   `openssl req -new -newkey rsa:2048 -nodes -keyout pass.key -out pass.csr -subj "/CN=VTK Event Tickets/O=Vlaamse Technische Kring/C=BE"`
2. Op developer.apple.com: Identifiers, `pass.be.vtk.tickets`, Create
   Certificate. Laad `pass.csr` op en download `pass.cer`.
3. Naar PEM: `openssl x509 -inform DER -in pass.cer -out pass.pem`, en het
   tussencertificaat (G4, niet het oude G1) ook:
   `curl -O https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer && openssl x509 -inform DER -in AppleWWDRCAG4.cer -out wwdr.pem`.
4. Controle: `openssl x509 -in pass.pem -noout -pubkey` en
   `openssl pkey -in pass.key -pubout` moeten hetzelfde geven, en de `UID` in
   het onderwerp van `pass.pem` is de Pass Type ID, de `OU` de Team ID.
5. `WALLET_APPLE_SIGNER_CERT`, `WALLET_APPLE_SIGNER_KEY` en
   `WALLET_APPLE_WWDR_CERT` in de `.env`, op één regel met `\n` in plaats van
   de regeleinden. Een container leest zijn `env_file` enkel bij het aanmaken:
   wacht op de volgende deploy, of maak `web` opnieuw aan met
   `docker compose -f infra/docker-compose.yml up -d --no-build web`.

## Boekhoudcodes

Every ticket sale picks an accounting code (`TicketEvent.accountingCodeId`), and
so does the membership fee (`leden.config`, default 730000). The code goes into
the payment details, so the treasurer can split a Bancontact credit or a Mollie
payout per code without looking up orders. The list lives in
`/admin/boekhoudcodes` (`accounting.manage`); the migration
`20261003120000_accounting_codes` seeds the chart of accounts of the kring, and
`20261003190000_accounting_codes_analytic` corrected it after the accountant
answered (see below). The kring choices behind it are in
`docs/design-decisions.md` ("Boekhoudcodes in de betaalinfo").

`/admin/boekhoudcodes` also shows the net ticket revenue per code, summed from the
copy on the order (`lib/accounting/ticketTotals.ts`). The statuses and the net
formula are those of the revenue per event, so a refund lowers the total as soon
as it has succeeded. A main account includes its sub codes. Orders under a code
that is no longer in the list, or without a code, get their own block under the
list instead of dropping out of the sum.

| Concern | Location |
| --- | --- |
| Table, sub codes (parent code, space, five digits), list order | `AccountingCode` in `schema.prisma` |
| Parsing, ordering, grouping, search (pure) | `apps/web/lib/accounting/codes.ts` |
| The picker in the event form, templates and membership | `apps/web/components/admin/AccountingCodePicker.tsx` |
| Queries, membership fallback to 730000 | `apps/web/lib/accounting/server.ts` |
| Create, edit, delete, reorder | `apps/web/app/actions/accountingCodes.ts` |
| The register in the admin (search, drag, edit in place) | `apps/web/app/[locale]/admin/boekhoudcodes/AccountingCodesEditor.tsx` |
| What Mollie gets: `"<code> <event>"`, order number in metadata | `mollieDescription()` in `packages/payments/src/mollie.ts` |
| What Bancontact gets: code as `reference` and `bulkId`, event first in `description` | `paymentReference()` / `paymentBulkId()` / `paymentDescription()` in `packages/payments/src/bancontact.ts` |
| Copy on the order at checkout | `createTicketCheckout()` in `lib/ticketing/orders.ts` |
| Per code and per payment method | `accountingCodeRows()` in `lib/ticketing/statsCompute.ts` |

- **An order copies the code and its name** (`TicketOrder.accountingCode`,
  `accountingCodeName`; `MembershipPayment` the same). Changing the event's code,
  renaming or deleting a code never moves what was sold: the statistics count
  an order under the code its payment details carried, so an event that
  switched halfway shows both, each with its tickets, money and period. A second
  payment attempt on the same order (`startOrderPayment`) uses the order's code,
  not the event's.
- **Orders from before the codes have `NULL`** and show as "Zonder
  boekhoudcode". Nothing is backfilled: their payment details carried no code.
- **The event form requires a code, and so does publishing.** An event from
  before the codes keeps selling; its settings show a warning until someone
  picks one. What was sold under which code is in the event's statistics, not
  next to the field.
- **The picker is a search field, not a native select.** Seventy codes in a
  plain list meant scrolling. Codes are grouped per main account with a line
  between groups; a sub code shows only its own five digits under its main
  account. Typing "internationaal" leaves that main account with all its sub
  codes; "cantus" leaves the Cantussen of every main account that has one, each
  under its own heading; every extra word narrows further
  (`filterAccountingCodeGroups`). The value is a real form field, so the server
  actions read the same FormData; it is not `readOnly`, because a read-only
  field skips `required`.
- **A template can suggest a code** (`TicketEventTemplate.accountingCodeId`,
  optional). An event from that template gets it pre-filled and can still
  change it; "Bewaar als sjabloon" copies the event's code. The built-in cantus
  template names its code by the code itself (`accountingCode: "700100 10001"`),
  since an id differs per database.
- **A sub code is written `"<main> <analytic>"`, with a space**: `"700120 12002"`.
  The five digits are an analytic code that the accountant enters in a separate
  field, not an extension of the account number; written together
  (`"70012012002"`, the first version) they had to be split again by hand.
  `subCode()` composes it, `subSuffix()` takes the five digits back off. The
  search also finds the old spelling without the space.
- **The list has its own order** (`AccountingCode.sortOrder`), dragged in the
  admin; the picker follows it. A new code lands before the first sibling with a
  higher code. Dragging a sub code into another main account changes its code,
  so the admin asks first and names the new code
  (`reorderAccountingCodesAction`); a main account never becomes a sub code by
  dragging.
- **The correction of `20261003190000`** fixed two ranges that were still on
  their old numbers (Onthaal 700101 is 10101-10103, Bedrijvenrelaties 704100 is
  41001-41009) and moved every sub code to the spaced form. It also rewrote the
  copy on orders and membership payments already made: an exception to "what was
  sold never moves", because the old strings were our mistake and not a choice
  of the treasurer, and the statistics would otherwise count one account twice.
  The bank statement and Mollie still show the old string for those payments.
- **Bancontact bundles per code.** The code also goes as `bulkId`: when bundling
  is on for the payment profile, Bancontact pays out one transfer per bundle, so
  each code gets its own transfer instead of one deposit mixing ten events. When
  bundling is off, the provider ignores the field. Without a code it stays out,
  so the profile's own setting applies.
- **Without a code nothing changes for the provider**: Mollie keeps
  `"<event> - <order number>"`, Bancontact the order number as reference. The
  equipment rental (`apps/logistiek`) does not send a code yet.
- The orders search and CSV export match the provider payment id, and the export
  carries the code and that id, to lay an order next to a line of a Mollie payout.

## File map

### Routes: public (`apps/web/app/[locale]/...`)
- `tickets/page.tsx`: public shop list (`/tickets`)
- `tickets/[slug]/page.tsx`: event + purchase page
- `tickets/[slug]/voorverkoop/[token]/route.ts`: de private voorverkooplink
  (cookie, dan door naar de shop)
- `tickets/[slug]/prive/[token]/route.ts`: de privélink van een privé-event
  (cookie, dan door naar de shop, die zonder die cookie een 404 geeft)
- `account/page.tsx`: personal ticket overview in the "Mijn VTK" section
- `tickets/bestelling/[orderId]`: order + QR

### Routes: admin (`apps/web/app/[locale]/admin/tickets/...`)
- `page.tsx`: event list / management
- `new/page.tsx`: create event (kies hier een sjabloon)
- `sjablonen/page.tsx`: beheer van de ticketsjablonen (`tickets.templates`)
- `[eventId]/{instellingen,toegang,deelnemers,bestellingen}`: settings (ticket
  types), access/grants, attendees, orders
- `[eventId]/statistieken` en `statistieken/page.tsx`: ticketstatistieken per
  event en voor een selectie (zie "Statistieken en herkomst")

### Routes: scanner
- `apps/web/app/(scanner)/scan/[eventId]/page.tsx`: camera scanner (no locale
  prefix). Requires session + `SCAN` capability. Needs HTTPS or localhost for
  camera access.

### Offline scannen

Een deur zonder bereik (kelder, tent, hal) is de regel, niet de uitzondering.
Voorheen weigerde de scanner elke scan zolang `navigator.onLine` false was; nu
werkt hij door.

**Hoe het werkt.** Bij het laden haalt het toestel een *manifest* op: de lijst
geldige tickets van dit event (`code`, `version`, `checkedIn`, naam, type). Valt
het netwerk weg, dan beslist het toestel daarmee zelf en gaat de scan in een
wachtrij in localStorage. Zodra er weer verbinding is, wordt die wachtrij in
blokken van honderd naar `scan/batch` gestuurd.

**Waarom geen handtekeningcontrole op het toestel.** De QR is een HMAC-token
(`createTicketCredential`). Dat op het toestel verifiëren vraagt
`TICKETING_TOKEN_SECRET`, en wie die telefoon uitleest kan dan zelf tickets
maken. Offline controleren we dus op lidmaatschap van het manifest plus het
versienummer. Gevolg: wie een geldige code van iemand anders kent, geraakt
offline binnen. Dat conflict komt bij het synchroniseren alsnog boven, want de
server doet de volledige controle en meldt de tweede scan als `ALREADY_USED`; de
scanner toont die gevallen in een balk die blijft staan tot iemand ze wegklikt.

**Waarom opnieuw versturen veilig is.** Elke scan draagt een `clientScanId` en
`TicketScanLog.clientScanId` is uniek: een synchronisatie die halverwege afbreekt
kan gewoon opnieuw. Ook een offline *geweigerde* scan gaat mee, zodat het
scanlogboek compleet blijft.

**Grenzen.** Boven de 5000 geldige tickets (`MANIFEST_LIMIT` in `scanner.ts`)
krijgt het toestel geen manifest en scant het enkel online; met een halve lijst
zou het geldige tickets weigeren. Dubbels *aan dezelfde deur* worden offline
herkend, dubbels *tussen deuren* pas bij het synchroniseren: daarvoor is
communicatie tussen de toestellen nodig. Wil je dat live, zet dan een lokale
router of hotspot aan de ingang; LoRa-mesh (Meshtastic) haalt de EU-duty-cycle
niet bij de toeloop van een galabal, en Web Bluetooth bestaat niet op iOS.

### Wie mag een tickettype kopen

`TicketType.audience` bepaalt per tickettype wie het ziet en koopt. Zeven waarden,
en ze zijn **na het aanmaken aanpasbaar** in het bewerkpaneel per rij op
`/admin/tickets/<id>/instellingen` (dezelfde `MANAGE_INVENTORY`-capability als de
kleur):

| waarde | in de admin | gedrag |
| --- | --- | --- |
| `PUBLIC` | "Leden en niet-leden" | iedereen, ook zonder account |
| `MEMBERS` | "Alleen leden" | het type verdwijnt uit de lijst van een uitgelogde bezoeker; de shop toont hem een inlogscherm |
| `HONORARY` | "Alleen ereleden" | enkel voor `User.honoraryMember`; voor alle anderen bestaat het type niet |
| `FIRST_YEARS`, `LAST_YEARS`, `INTERNATIONALS`, `ALUMNI` | "Alleen eerstejaars", ... | enkel voor wie volgens het studieprofiel bij die doelgroep hoort (`ticketAudiencesForProfile`); voor alle anderen bestaat het type niet, een uitgelogde bezoeker krijgt een loginhint (`audienceLoginHint`) |

De doelgroepen zijn die van de kalender, met dezelfde afleiding
(`lib/calendar/audienceProfile.ts`). Eerste- en laatstejaars tellen enkel met
een studiebevestiging van de lopende ronde. Het profiel wordt gelezen in
`lib/ticketing/viewerProfile.ts`, door de shop en door de checkout.

"Lid" betekent hier **iemand met een VTK-account die ingelogd is**. Er is geen
lidkaart- of lidgeldmodel in de database, dus een fijner onderscheid bestaat niet
en kan dit veld ook niet maken.

De drie regels staan als pure functies in `apps/web/lib/ticketing/audience.ts`:
`ticketAudienceFrom` (onbekende invoer valt naar `PUBLIC`, nooit naar een
strengere of ruimere groep), `ticketTypeRequiresLogin` en `ticketTypeIsHidden`.
Ze zijn bewust puur en gedeeld, want de regel wordt op drie plaatsen gelezen
(`queries.ts` voor de shop, `orders.ts` als slot bij het afrekenen, het
beheerformulier) en stond er eerder twee keer in een eigen vorm;
`apps/web/test/ticketAudience.test.ts` legt ze vast.

**Drie dingen die makkelijk misgaan.**

- **Een gratis ticket vereist altijd een login**, ook bij `PUBLIC`
  (`ticketTypeRequiresLogin`). Zonder account is een gratis ticket niet aan één
  persoon te binden en is de voorraad in een handomdraai leeg. Het beheerpaneel
  zegt dat erbij, anders lijkt "leden en niet-leden" te liegen.
- **De erelidcontrole staat in `createOrder` vóór de logincontrole.** Andersom
  krijgt een uitgelogde bezoeker die zo'n type-id meestuurt een `LOGIN_REQUIRED`
  in plaats van een `INVALID_TICKET_TYPE`, en dat verraadt dat het type bestaat.
- **Een wijziging geldt enkel voor nieuwe bestellingen.** `audience` wordt
  alleen bij het afrekenen gelezen, en de bestelregel draagt haar eigen naam- en
  prijskopie; reeds verkochte tickets blijven dus gewoon geldig. Het paneel
  vermeldt hoeveel tickets er al besteld zijn.

### Statistieken en herkomst

`lib/ticketing/statsCompute.ts` telt (puur, getest in `test/ticketStats.test.ts`),
`lib/ticketing/stats.ts` haalt de rijen op en beslist per event of de omzet
meetelt. Toegang is `VIEW_REPORTS`; de omzet vraagt `VIEW_FINANCE`. "Verkocht"
is overal een ticket met status `VALID`, op het moment van betaling, in
Brusselse tijd. De grafieken zijn `components/admin/DailyChart.tsx`, die naast
dagen ook weken, uren, weekdagen en kwartieren op de x-as aankan
(`keyFormat`).

**Herkomst.** Elke bestelling draagt `source` en `sourceCampaign`
(`lib/ticketing/source.ts`). De shop leidt ze af bij het laden
(`useLandingSource`): eerst `?via=` of `utm_source`, dan een klik-id als
`fbclid`, dan de referrer (enkel host of een grove plek op de site). Onze eigen
links naar een ticketpagina of eventpagina zetten `via` met `withSource`
(`home-agenda`, `home-evenementen`, `nieuws`, `kalender`, `tickets`,
`voorverkoop`, `bestelling`); een eventpagina geeft de hare door via
`TicketShopLink`. Een nieuwe plek die naar tickets linkt, krijgt ook een `via`
en een naam in `SOURCES`, anders telt ze als "elders op vtk.be" of erft ze de
referrer van het eerste bezoek (`document.referrer` verandert niet bij een
navigatie binnen de site).

- `null` = bestelling van voor de meting of van een pagina zonder de nieuwe
  code; de statistieken tonen dat als "niet gemeten", los van "direct".
- De parameters gaan na het lezen uit de adresbalk, zodat wie de link
  doorstuurt de herkomst niet meegeeft. Geen cookie en geen storage.
- De checkout schoont de waarde opnieuw op (`sanitizeSourceKey`) en weigert
  nooit een bestelling om een rare herkomst.
- Het VTK Bureau gebruikt hetzelfde systeem voor zijn inschrijvingen
  (`MeetingReservation.source`), met een eigen tab Statistieken op
  `/admin/bureau`. Zie "Statistieken van het VTK Bureau" in
  `docs/design-decisions.md`. Verander je hier een sleutel of `SOURCES`, dan
  verandert die ook daar.

### Kleur per tickettype

Een tickettype draagt een `color`: een key uit het palet in
`apps/web/lib/ticketing/ticketColors.ts`, geen vrije hexwaarde. De kleur reist mee
tot in de scanner: bij een **aanvaard** ticket vult ze het volledige
feedbackvlak en staat de naam van het type als grootste woord op het scherm. Aan
een cantus is dat het verschil tussen water, bier en eigen drank, van drie meter
zichtbaar voor wie tapt.

**Twee regels die niet mogen schuiven.** Bij *dubbel* of *geweigerd* overrulen
oranje en rood die typekleur volledig; een geweigerd bierticket dat geel oplicht,
gaat binnen. En de kleur is nooit het enige signaal: type en oordeel staan er
altijd als tekst bij, want een op de twaalf mannen ziet rood en groen niet uit
elkaar en die staat even goed aan de deur.

De kleur komt live van `TicketType`, niet van een kopie op de bestelregel zoals
`ticketTypeName`. Die naamkopie bestaat om de geschiedenis vast te houden bij een
hernoeming; een kleur wil je net kunnen bijsturen tot vlak voor de deur opengaat.
De palet-keys zitten als CSS-variabelen (`--ticket-color-*`) in
`apps/web/app/design/vtk-tickets.css`.

### Kaartcheck-in met de studentenkaart

Aan een cantus moet iedereen snel binnen, en een QR opzoeken op een telefoon in
een rij van tweehonderd man is traag. Staat `TicketEvent.cardCheckIn` aan, dan kan
de deurploeg de **studentenkaart** laten lezen in plaats van de QR te scannen.

**Hoe de kaart aan een ticket raakt.** `TicketOrderItem.rNumber` (uniek per event)
is het aanknopingspunt. Bij een aankoop vult `createTicketCheckout` daar het
r-nummer van de **ingelogde koper** in, op de eerste bestelregel. Wie vier tickets
koopt voor zijn vrienden, levert dus drie regels zonder r-nummer op: die gaan met
de QR binnen, of iemand vult het nummer bij op
`/admin/tickets/<event>/deelnemers`. Botst het r-nummer met een regel die er al is,
dan blijft het veld leeg; een aankoop mag nooit stukvallen op deze index.

**Online.** De lezer gedraagt zich als een toetsenbord en tikt `serial;cardAppId`.
Dat gaat naar `POST /api/tickets/events/[eventId]/scan/card`, dat de kaart via de
gedeelde `resolveStudentCard` (eigen `StudentCard`-tabel, anders KU Leuven) tot een
r-nummer herleidt, daarmee de bestelregel opzoekt en vanaf de ticketcode door
dezelfde `scanTicket` loopt als een QR. Zelfde transactie, zelfde logboek, zelfde
uitkomsten voor een al gescand, geannuleerd of terugbetaald ticket. De
handtekening ontbreekt, net als bij een handmatig ingetikte code; de kaart is hier
het bewijs.

**Offline.** Het manifest draagt een tabel `gehashte kaart -> ticketcode`, plus de
salt waarmee ze gehasht is (`lib/ticketing/cardHash.ts`). Het toestel zoekt de
kaart daarin op en gaat vanaf de gevonden ticketcode door de gewone offline-weg:
manifestcontrole, wachtrij, `clientScanId`, synchroniseren. Er is dus geen tweede
soort wachtrij en geen tweede soort conflict.

- Enkel kaarten die bij ons al eens gelezen zijn (Theokot, deur, fakscanner)
  staan in die tabel: alleen die kennen we zonder KU Leuven te bellen. Wie zijn
  kaart nog nooit ergens liet lezen, moet zonder netwerk zijn QR bovenhalen.
- De hash is pseudonimisering, geen geheimhouding: de salt staat in hetzelfde
  bestand op hetzelfde toestel. Wat ze wél doet, is voorkomen dat er een lijst
  echte kaartnummers van achthonderd mensen in de localStorage van een
  ledentelefoon staat, en dat twee manifesten aan elkaar te leggen zijn.

**Een kaart die niets oplevert** gaat evengoed het logboek in, als `INVALID` met de
reden in `TicketScanLog.metadata` (`CARD_UNREADABLE`, `NO_TICKET`,
`CARD_CHECKIN_DISABLED`) en zonder `credentialFingerprint`. Een hash van het
kaartnummer zou een stabiele verwijzing naar één persoon zijn die het archiveren
overleeft, en dat is net wat het wissen hieronder wil vermijden.

**Bewaartermijn.** Bij het archiveren van een event wist `saveTicketEventStatusAction`
alle `rNumber`-velden van dat event. Het logboek en de bestellingen blijven, het
r-nummer verdwijnt: na de cantus heeft het geen functie meer.

**Waarom een lezer en geen NFC in de browser.** De KU Leuven-kaart is MIFARE
DESFire; Web NFC leest enkel NDEF en bestaat sowieso niet op iOS. Een
keyboard-wedge lezer (USB of bluetooth) is de enige variant die in een browser
werkt, en het is dezelfde lezer die al aan de Theokot-balie ligt.

### Zoeken op naam

Naast de camera en het handmatige codeveld heeft de scanner een knop **Op naam**:
die opent de deelnemerslijst uit hetzelfde manifest, met een zoekveld op naam of
code. Inchecken vanuit de lijst loopt door exact dezelfde `processCredential` als
een gescande QR, dus de dedup, de wachtrij en het scanlogboek gelden onverkort.
Werkt dus ook offline. Wie al binnen is, staat als "Binnen" met een uitgeschakelde
knop; dat komt uit `checkedIn` in het manifest plus wat dit toestel zelf scande.

### Op het beginscherm zetten

De scanner is installeerbaar als aparte app ("VTK Scanner"), zodat er geen
browserbalk over het camerabeeld staat en de deurploeg met één tik start. Drie
stukken horen bij elkaar:

- `app/manifest.ts`: `id`/`scope`/`start_url` op `/scan`. Die `scope` doet meer
  dan het lijkt: buiten `/scan` is de pagina niet installeerbaar, dus de browser
  biedt dit nooit aan op de publieke site. Eén manifest op de conventionele plek
  volstaat daardoor; een tweede op een geneste route werkt trouwens niet, want de
  bestandsconventie wint van `metadata.manifest` in een geneste layout.
- `public/sw.js`: een smalle service worker. Nodig omdat Chrome zonder
  geregistreerde worker met fetch-handler nooit `beforeinstallprompt` vuurt, én
  omdat de scanner anders offline niet eens opstart. Cachet enkel `/scan*` en de
  gehashte build-assets; API-antwoorden nooit (een hergebruikt scan-antwoord zou
  iemand een tweede keer binnenlaten). Registratie gebeurt enkel in productie:
  in dev zou hij hot-reloadchunks vasthouden.
- `components/ticketing/scanner/InstallButton.tsx`: vangt `beforeinstallprompt`
  op (Android/Chrome) of toont de Deel-instructie (iOS/Safari, waar dat event
  niet bestaat), en verdwijnt zodra de app in `display-mode: standalone` draait.

`/scan` zelf is het keuzescherm met de evenementen waarvoor je scanrechten hebt
(`listScannableTicketEvents`, van twaalf uur na afloop tot een maand vooruit).
Dat scherm bestaat omdat het icoon ergens moet landen dat volgende maand nog
klopt; een scanner-URL van één event is dat niet.

### De native app

Naast de PWA zit de scanner ook in de **VTK-app** (de repo `vtk-app`, voor iOS en
Android), enkel zichtbaar voor wie iets te scannen heeft. Tot november 2026 was
dat een aparte Expo-app, **VTK Scanner** (`vtk-scanner-app`); die is daarin
opgegaan en staat enkel nog als archief. De app doet exact hetzelfde werk als de
webscanner en praat met dezelfde endpoints; de webscanner blijft staan als webweg
en als vangnet. Alles over de app-kant staat in `vtk-app/docs/scanner.md`.

- **Ze bevat geen tweede kopie van de regels.** De app roept `scanner/bootstrap`,
  `scan`, `scan/batch`, `scan/card` en `scan/reverse` aan zoals `ScannerApp.tsx`
  dat doet, met dezelfde `clientScanId` als idempotentiesleutel. De offline-
  beslissing is een poort van `components/ticketing/scanner/offline.ts`.
- **Ze meldt zich aan met een sessiecookie, niet met een token.** De app toont
  `/inloggen` in een WebView; `fetch` deelt in React Native de cookie-opslag van
  het toestel met die WebView, dus het better-auth cookie reist vanzelf mee. Dat
  is bewust: er ís geen tokenpad naar deze endpoints (de OAuth-provider geeft
  opaque tokens die enkel voor UserInfo gelden, en `TicketScanDevice.tokenHash`
  authenticeert niets), en zo werkt een KU Leuven-login ook gewoon.
- **De lijst van events komt uit `GET /api/app/v1/scan/events`**, met de stand per
  event erbij, en `abilities.scanTickets` volgt diezelfde lijst. `GET
  /api/tickets/scanner/events` bestond enkel voor de aparte scanner-app en wordt
  door de VTK-app niet gebruikt.
- Wijzig je hier het scan-contract, het manifestformaat of het hashformaat van
  `cardHash.ts`, werk dan `vtk-app/src/scanner/` mee bij. Het hashformaat faalt
  stil: de app vindt dan offline geen enkele kaart meer.

### API (`apps/web/app/api/tickets/...`)
- `checkout/route.ts`: start an order + checkout
- `mollie/webhook/route.ts`: Mollie payment/refund callback
- `bancontact/webhook/route.ts`: Bancontact payment callback
- `orders/[orderId]/pay/route.ts`: start a payment with a chosen method
- `orders/[orderId]/bancontact/qr/route.ts`: QR for a live Bancontact payment
- `mock/complete/route.ts`: dev-only instant "payment complete"
- `maintenance/route.ts`: reconciliation + outbox flush (Bearer `TICKETING_MAINTENANCE_SECRET`)
- `scanner/events/route.ts`: de evenementen waarvoor je scanrechten hebt, voor de vroegere aparte scanner-app (de VTK-app gebruikt `/api/app/v1/scan/events`)
- `events/[eventId]/scanners`: scanners van dit event opvragen (`GET`), toevoegen
  (`POST {userId}`) of weghalen (`POST {grantId}`); enkel `MANAGE_SCANNERS`, en
  enkel de rol `SCANNER`, zodat deze weg nooit een OWNER kan degraderen
- `events/[eventId]/users/search`: iemand zoeken op naam, e-mail of r-nummer om
  als scanner toe te voegen; gescoped op de capability van het event en niet op de
  globale `users.search`-permissie
- `events/[eventId]/scanners/invite`: een verse uitnodigings-QR (`MANAGE_SCANNERS`).
  Het token (`vtks1.<base64url(eventId)>.<base36 vervaltijd>.<hmac>`, zie
  `lib/ticketing/crypto.ts`) leeft 30 seconden en het paneel ververst om de 20;
  daardoor is een doorgestuurde screenshot dood. De landingspagina is
  `app/(scanner)/scan/uitnodiging/page.tsx`, die na het inloggen de rol `SCANNER`
  toekent en doorverwijst naar `/scan/<eventId>` of naar de VTK-app
  (`vtk://scan/<eventId>`)
- `events/[eventId]/scan`, `.../scan/batch`, `.../scan/card`, `.../scan/reverse`,
  `.../scanner/bootstrap`: scanning (`scan/batch` leegt de offline wachtrij,
  `scan/card` checkt in met een studentenkaart)
- `events/[eventId]/{stats,exports/*}`, `orders/[orderId]/{status,access}`,
  `[ticketId]/pdf`: supporting endpoints

### Domain logic (`apps/web/lib/ticketing/`)
- `orders.ts`: `createTicketCheckout`, `fulfillPaidOrder`, `expirePendingOrder`,
  `releaseExpiredOrders` (order lifecycle + gateway orchestration)
- `inventory.ts`: capacity reservation (race-safe), including the caps for
  members and non-members per pool
- `seats.ts`: pure; what counts as a member seat (`isMemberSeat`) and what a
  pool still has for members and non-members (`poolRemaining`). Shared by the
  checkout, the shop queries and the admin. See "Plaatsen: potten met een
  plafond voor leden" in `docs/design-decisions.md`
- `refunds.ts`: `requestTicketRefund`, `completeTicketRefund`, `failTicketRefund`
- `voidTicket.ts`: `voidTicketWithoutRefund`, one attendee out of an order
  without refund (`VOID`, seat freed, order stays paid). The attendees tab
  offers it next to a refund through Mollie; see `docs/design-decisions.md`,
  "Een deelnemer verwijderen".
  With "De koper mailen" the buyer gets `ticketCancelledMail` with the admin's
  reason, as a `TICKET_CANCELLED` outbox message next to `ORDER_CONFIRMATION`.
- `orders.ts` › `issueManualTicket`: a ticket issued by the organiser from the
  attendees tab, as a one-ticket order with payment provider `manual` (amount
  free to choose, default 0, refunded by hand like Bancontact). See
  `docs/design-decisions.md`, "Tickets met de hand".
- `changeTicketType.ts`: upgrade or downgrade one ticket to another type of the
  same event. Moves the seat between pools, keeps the money and the QR; the
  buyer can get `ticketChangedMail` (`TICKET_CHANGED` in the outbox).
- `attendeeRecipients.ts` (pure) and `attendeeRecipientsServer.ts`: who gets
  "Deelnemers mailen" (`attendeeMessageMail`, `ATTENDEE_MESSAGE`). The outbox
  claims those last, so a message to hundreds does not hold up order
  confirmations.
- `reconciliation.ts`: polls PENDING payments/refunds against the provider
- `scanner.ts`: scan authorization + validation
- `authorization.ts`: capability checks (`canCreateTicketEventForGroup`, `requireTicketEventCapability`)
- `config.ts`: env-driven config (provider, base URL, secrets, reservation window)
- `crypto.ts`: signed ticket credentials + order access tokens
- `ticketColors.ts`: het palet per tickettype (key, geen hex)
- `audience.ts`: wie een tickettype ziet en koopt (`PUBLIC` / `MEMBERS` /
  `HONORARY`); puur, gedeeld door de shop, de kassa en het beheer
- `presale.ts`: de voorverkoop (`TicketEvent.presaleLeadMinutes`,
  `presalePraesidium`, `TicketEventPresaleGroup`); puur, en net als `audience.ts`
  gedeeld door de shoplijst, de eventpagina en `createOrder`. `viewerSalesStart`
  geeft de verkoopstart zoals **deze** bezoeker ze heeft; al de rest rekent
  gewoon met een venster. `nonMemberTypeSalesStart` doet hetzelfde voor de
  niet-ledenplaatsen van een type met `TicketType.nonMemberDelayMinutes`
  (niet-leden zoveel na de leden). Zie `docs/design-decisions.md` voor de
  kringkeuzes
- `privateLink.ts`: de privéverkoop (`TicketEvent.isPrivate`, `privateToken`).
  `hasPrivateTicketAccess` is het slot in `getPublishedTicketEventBySlug` en in
  `createTicketCheckout`; de lijsten (`listPublishedTicketEvents`, het nieuws,
  `eventPage.ts` voor de kalender, homepage en app) laten een privé-event
  gewoon weg. `shopPath.ts` bepaalt waar het beheer naartoe linkt. Zie
  `docs/design-decisions.md`
- `cardHash.ts`: het hashformaat van de studentenkaart in het offline-manifest;
  draait bewust aan beide kanten
- `mail.ts`, `outbox.ts`: durable confirmation-mail queue
- `mailBundle.ts`: the ticket PDF and the Apple Wallet passes that ride along
  with that mail, plus the Google Wallet save links (best effort: a failing
  generator or provider never blocks the confirmation itself)
- `money.ts`, `time.ts`, `pdf.ts`, `csv.ts`, `http.ts`, `access.ts`, `queries.ts`: helpers

### Components (`apps/web/components/ticketing/`)
- `public/TicketShop.tsx`: buyer checkout UI (quantity steppers, attendee form)
- `public/TicketPass.tsx`: renders the QR from the ticket credential
- `public/OrderStatus.tsx`, `TicketEventCard.tsx`, `AccessExchange.tsx`
- `admin/TicketEventForm.tsx`, `TicketSetupEditor.tsx` (tickets en plaatsen bij
  het aanmaken en in sjablonen), `TicketTypeManager.tsx` (plaatsen en
  tickettypes van een bestaand event), `TicketQuestionManager.tsx`,
  `RefundOrderForm.tsx`, `EventAdminNav.tsx`, `StatusBadge.tsx`, `AdminMetric.tsx`
- `scanner/ScannerApp.tsx`: `@zxing/browser` camera scanner (rear camera)

### Styling
- `apps/web/app/design/vtk-tickets.css`

## Sjablonen

Een cantus is elke keer dezelfde verkoopomgeving op een andere dag: vier tickets
(bier en water, lid en niet-lid), één per bestelling, verkoop die enkele dagen
vooraf opent. Dat stond vroeger nergens, dus werd het per event opnieuw
ingetikt. Nu staat het in een **ticketsjabloon**.

**Een sjabloon bewaart offsets, geen datums.** `TicketEventTemplate` heeft
`timeOfDay`, `durationMinutes`, `salesOpensMinutesBefore` en
`salesClosesMinutesBefore`; hetzelfde sjabloon moet op elke dag neergezet kunnen
worden, en de verkoop opent "drie dagen vooraf", niet "op 19 september". Zelfde
keuze als `ShiftTemplateEntry.startOffsetMinutes`. `applyTicketTemplate()` zet
die offsets om zodra er een dag gekozen is.

- Datamodel: `TicketEventTemplate` + `TicketEventTemplateType` +
  `TicketEventTemplateQuestion` (`packages/db/prisma/schema.prisma`). Het
  meegeleverde cantussjabloon staat in
  `packages/db/src/ticketEventTemplates.ts` en wordt create-only geseed op zijn
  `slug`; `builtIn` maakt het bewerkbaar maar niet verwijderbaar.
- Pure laag: `lib/ticketing/templates.ts` (types, offsets, `parseTemplateTypes`,
  `parseTemplatePools`, `parseTicketSetup`, `parseTemplateQuestions`), client én
  server. De potten van een sjabloon staan als JSON in
  `TicketEventTemplate.pools` (leeg = één pot met `capacity`), en elk ticket
  wijst er met `poolCode` naar. Lezen:
  `lib/ticketing/templateStore.ts` (server-only, met terugval op de meegeleverde
  sjablonen zolang de tabel leeg is).
- Toepassen: `components/ticketing/admin/TicketEventCreate.tsx` op
  /admin/tickets/new. Je kiest een sjabloon en een **dag**; het formulier
  eronder wordt daarmee voorgevuld en blijft volledig aanpasbaar. De tickets
  en de plaatsen staan in `TicketSetupEditor` en reizen als JSON in twee
  verborgen velden (`ticketTypesData`, `poolsData`) naar
  `createTicketEventAction`, zoals de shiftsjablonen. Het sjabloonbeheer
  gebruikt hetzelfde scherm.
  Wisselen van sjabloon of dag herbouwt het formulier (remount op `key`), met
  een bevestiging zodra er al iets ingevuld is.
- De boekhoudcode van het sjabloon staat voorgevuld in het formulier, net als
  de post; leeg betekent dat de maker ze zelf kiest (zie "Boekhoudcodes").
- Wat het scherm níét vraagt, komt rechtstreeks uit het sjabloon: de
  deelnemersvragen, het bevestigingsbericht, de voorverkoop en het
  ticketontwerp. `status` blijft DRAFT: publiceren blijft een bewuste tweede
  handeling.
- **Het ontwerp reist zonder afbeeldingen.** Artwork en logo's staan per event
  onder `ticket-design/<eventId>/` en worden bij het uitlezen tegen dat ene
  event gecontroleerd (`design.ts:assertEventAssetKeys`), dus een gekopieerde
  key hoort bij een ander event en zou het ontwerp stil laten terugvallen.
  `templateDesign()` houdt enkel de sjabloonkeuze, de kleuren en de footer over.
- Beheren: /admin/tickets/sjablonen (`tickets.templates`), plus "Bewaar als
  sjabloon" op de instellingen van een bestaand event
  (`saveTicketTemplateFromEventAction`): dat neemt de tickettypes, de potten
  met hun plafonds, vragen, teksten en instellingen over en rekent de datums terug naar offsets.
- Tests: `apps/web/test/ticketTemplates.test.ts`, puur op `lib/ticketing/templates.ts`;
  `ticketSeats.test.ts` voor de plaatsen per soort.

## Permissions

- Groups + per-group `MembershipRole` (`MEMBER` | `LEAD`) in
  `packages/db/prisma/schema.prisma`; fine-grained codes in
  `packages/db/src/permissions.ts`.
- `tickets.create`: create ticket events for own group (granted to `IT` and
  `GROEP5` by the seed). `tickets.manageAll`: global ticket admin (explicit).
- `tickets.templates`: de sjablonen bewerken. Een sjabloon *kiezen* hoort bij
  `tickets.create`; het *schrijven* stuurt elk event dat iemand daarna aanmaakt.
- Per-event capabilities via grants: `OWNER`/`MANAGER` grants include `SCAN`.
  Superadmins bypass all checks.
- `SCANNER` draagt **enkel `SCAN`**, bewust zonder `VIEW_EVENT`: die capability
  bewaakt `admin/tickets/[eventId]/layout.tsx`, en wie aan de deur staat hoort niet
  in het beheer. Om dezelfde reden telt scannen niet mee in
  `canAccessAnyTicketEvent()`, dat de Tickets-tab in de adminnavigatie bepaalt.
- `MANAGE_SCANNERS`: smaller than `MANAGE_ACCESS`: scanners toevoegen en
  weghalen, en niets anders. `OWNER` en `MANAGER` dragen ze, zodat de leads van
  de organiserende post een deurploeg kunnen samenstellen zonder het
  eigenaarschap of de financiële rollen te kunnen verzetten.

### Standaard scantoegang

Naast de grants staat één regel in code: **elke praesidiumpost mag elk event
scannen, en een werkgroep enkel de events van haar eigen werkgroep.** Ze geeft de
rol `SCANNER` (`VIEW_EVENT` + `SCAN`) en niets meer, en `TicketEvent.openScanning`
zet ze per event uit voor een gevoelige gastenlijst. De kringkeuze en het gevolg
(wie kan scannen, ziet alle deelnemersnamen, want het manifest reist mee) staan in
`docs/design-decisions.md`.

De regel staat als twee pure functies in `lib/ticketing/authorization.ts`:
`hasOpenScanAccess` voor de capability-kant en `openScanningWhere` voor de twee
SQL-kanten (`listScannableTicketEvents`, `canAccessAnyTicketEvent`). Ze zijn
bewust puur, want dezelfde regel stond hier al drie keer in een eigen vorm en
groeit anders uit elkaar; `apps/web/test/authorization.test.ts` legt ze vast.

## Local testing

- **Seed users** (`packages/db/prisma/seed.ts`): committee accounts
  `<group>@vtk.prototype` (e.g. `it@vtk.prototype`, an IT LEAD) with password
  `prototype` (override via `SEED_PROTOTYPE_PASSWORD`). No student account is
  seeded: create one via `/admin/gebruikers` or a small script (a user with no
  group membership = a plain student).
- **Mock provider** (default, offline): `TICKETING_PAYMENT_PROVIDER=mock`,
  `TICKETING_PUBLIC_URL=http://localhost:3000`. Payment "completes" instantly via
  `mock/complete`.
- **Mollie test provider** (real hosted checkout, choose paid/failed): set
  `TICKETING_PAYMENT_PROVIDER=mollie`, a `test_...` `MOLLIE_API_KEY`, and point
  `TICKETING_PUBLIC_URL` + `BETTER_AUTH_TRUSTED_ORIGINS` at an HTTPS tunnel
  (e.g. `cloudflared tunnel --url http://localhost:3000`) so Mollie can redirect
  back and reach the webhook. Restart `npm run dev` after env changes. See the
  README *Mollie hosted checkout* section for the full walkthrough.
- **Camera/scanner** needs HTTPS or `localhost`; a phone on a LAN IP is refused,
  so use the tunnel URL for `/scan/<eventId>` on mobile.
- Dev server runs `next dev --webpack` (never Turbopack: see `AGENTS.md`).

## Tests
- Unit: `npm run test --workspace=@vtk/web` (`apps/web/test/*.test.ts`)
- Integration (needs an isolated Postgres, not the seeded dev DB):
  `apps/web/test/integration/ticketing-db.integration.ts`: includes the Mollie
  webhook fulfil + dedup test (mocks `fetch` to Mollie).
