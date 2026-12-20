import { notFound } from 'next/navigation';
import Link from '@vtk/ui/link';
import { cancelVanBookingAction } from '@/app/actions/uitleen';
import { TripHelpers } from '@/components/trip-helpers';
import { TripShift } from '@/components/trip-shift';
import { mayCreateTripShift } from '@/lib/bijrijdshift';
import { EditTripForm } from './edit-trip-form';
import { CancelButton } from '@/components/cancel-button';
import { LoginGate } from '@/components/login-gate';
import { MarkSeen } from '@/components/mark-seen';
import { PageShell } from '@/components/page-shell';
import { PayButton } from '@/components/pay-button';
import { VanStatusBadge } from '@/components/status-badge';
import { reconcilePayments } from '@/lib/payments';
import { getLocale } from '@/lib/i18n';
import { canManage, getSession } from '@/lib/session';
import { formatDateTime, formatPriceCents, helperPhoneFor, toDatetimeLocalValue } from '@/lib/uitleen';
import {
  hasSucceededPayment,
  postMemberNames,
  teamEditsForTransport,
  tripShifts,
  vanBookingForMember,
} from '@/lib/uitleen-server';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: 'Ritaanvraag', en: 'Trip request' });

const SHIFT_URL = `${process.env.VTK_MAIN_URL || 'https://vtk.be'}/shift`;

export default async function VanBookingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ betaling?: string }>;
}) {
  const { id } = await params;
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) {
    return <LoginGate variant="trip" returnTo={`/vervoer/${id}`} />;
  }
  const en = locale === 'en';

  const { betaling } = await searchParams;
  // Ook de ritten van je eigen post, leesalleen; zie reservaties/[id].
  const postIds = session.groups.filter((group) => group.type === 'PRAESIDIUM').map((g) => g.id);
  let booking = await vanBookingForMember(id, session.user.id, postIds);
  if (!booking) notFound();
  const isOwner = booking.user.id === session.user.id;

  // Terug van de checkout: status meteen bij de provider ophalen (zie
  // reservaties/[id] voor de rationale).
  if (betaling && booking.payments.some((payment) => payment.status === 'PENDING')) {
    if ((await reconcilePayments(booking.payments)) > 0) {
      booking = (await vanBookingForMember(id, session.user.id, postIds))!;
    }
  }

  // Wat Logistiek aan deze aanvraag veranderde (F6.11). Voor wie ze indiende: een
  // collega ziet haar enkel, en wat hij zelf wijzigde telt niet mee.
  // De leden van de post om een bijrijder uit te kiezen (M25): enkel voor wie
  // zelf bij die post hoort of de rit aanvroeg, en enkel namen. Een post kent
  // haar eigen leden; een ander ziet hier niet wie er in een post zit.
  const pickGroupId =
    booking.groupId &&
    (booking.status === 'REQUESTED' || booking.status === 'APPROVED') &&
    (isOwner || session.groups.some((group) => group.id === booking.groupId))
      ? booking.groupId
      : null;
  const [teamEditMap, shiftMap, memberNames] = await Promise.all([
    teamEditsForTransport([{ id: booking.id, userId: booking.user.id }]),
    tripShifts([booking.id]),
    postMemberNames([pickGroupId]),
  ]);
  const pickMembers =
    pickGroupId && booking.group && (memberNames.get(pickGroupId)?.length ?? 0) > 0
      ? { groupName: en ? booking.group.nameEn : booking.group.nameNl, members: memberNames.get(pickGroupId)! }
      : null;
  const teamChanges = teamEditMap.get(booking.id) ?? [];
  const shifts = shiftMap.get(booking.id) ?? [];
  // De shift telt voor de post die de rit aanvroeg; een post waaraan ze enkel
  // doorgegeven is, ziet de rit wel maar zet er geen shift op.
  const canCreateShift = mayCreateTripShift(
    { userId: session.user.id, groupIds: session.groups.map((group) => group.id), manages: canManage(session) },
    { userId: booking.user.id, groupId: booking.groupId }
  );

  const paid = hasSucceededPayment(booking.payments) || booking.paidOfflineAt !== null;
  const cancellable =
    isOwner && (booking.status === 'REQUESTED' || booking.status === 'APPROVED') && !paid;

  return (
    <PageShell
      kicker={
        <Link href="/reservaties" className="hover:underline">
          ← {en ? 'My requests' : 'Mijn aanvragen'}
        </Link>
      }
      title="Transport"
    >
      {/* Zie de reservatiedetail: het merkteken "Gewijzigd" verdwijnt zodra je
          de rit zelf bekeken hebt (R5). */}
      {isOwner ? <MarkSeen target="transport" id={booking.id} /> : null}

      {/* `items-start`: zonder dat rekt de linkerkaart mee met de zijbalk, en
          bij een korte rit is dat een half scherm leeg wit. */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-vtk-ink">{booking.purpose}</h2>
            <VanStatusBadge status={booking.status} locale={locale} />
          </div>

          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="text-vtk-muted">{en ? 'Vehicle' : 'Voertuig'}</dt>
              <dd className="text-right font-medium text-vtk-ink sm:text-left">
                {en ? booking.vehicle.nameEn : booking.vehicle.nameNl}
              </dd>
            </div>
            {booking.pickupAddress ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Loading address' : 'Laadadres'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">{booking.pickupAddress}</dd>
              </div>
            ) : null}
            {booking.destination ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Destination' : 'Bestemming'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">{booking.destination}</dd>
              </div>
            ) : null}
            {booking.driver ? (
              <div className="flex justify-between gap-4 sm:grid sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-vtk-muted">{en ? 'Driver' : 'Chauffeur'}</dt>
                <dd className="text-right font-medium text-vtk-ink sm:text-left">{booking.driver.name}</dd>
              </div>
            ) : null}
          </dl>

          {/* Een rit van een collega uit je post: zichtbaar, niet van jou. */}
          {!isOwner ? (
            <p className="mt-4 rounded-lg border border-vtk-navy/10 bg-vtk-paper px-3 py-2 text-sm leading-6 text-vtk-body">
              {en
                ? `Requested by ${booking.user.name} for your post. You can see it; changing or cancelling stays with the requester.`
                : `Aangevraagd door ${booking.user.name} voor jouw post. Je kan ze bekijken; aanpassen of annuleren blijft bij de aanvrager.`}
            </p>
          ) : null}

          {/* Wat Logistiek aan de aanvraag veranderde (F6.11): bovenaan, want het is het enige in deze kaart dat jij niet zelf
              deed, en een goedkeuring met andere uren valt anders niet op. */}
          {teamChanges.length > 0 ? (
            <div className="mt-4 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              <p className="font-semibold text-vtk-ink">
                {en ? 'Logistics changed your request' : 'Logistiek paste je aanvraag aan'}
              </p>
              <ul className="mt-1 grid gap-0.5">
                {teamChanges.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {booking.memberNote ? (
            <p className="mt-4 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              <span className="font-medium text-vtk-ink">{en ? 'Your note:' : 'Jouw nota:'}</span> {booking.memberNote}
            </p>
          ) : null}
          {booking.adminNote ? (
            <p className="mt-3 rounded-lg bg-vtk-paper px-4 py-3 text-sm text-vtk-body">
              <span className="font-medium text-vtk-ink">{en ? 'Note from Logistics:' : 'Nota van Logistiek:'}</span>{' '}
              {booking.adminNote}
            </p>
          ) : null}
        </section>

        <aside className="h-fit rounded-[18px] border border-vtk-navy/10 bg-vtk-surface p-6">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-vtk-muted">{en ? 'From' : 'Van'}</dt>
              <dd className="text-right font-medium text-vtk-ink">{formatDateTime(booking.startAt, locale)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-vtk-muted">{en ? 'To' : 'Tot'}</dt>
              <dd className="text-right font-medium text-vtk-ink">{formatDateTime(booking.endAt, locale)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-vtk-muted">{en ? 'Price' : 'Prijs'}</dt>
              <dd className="font-medium text-vtk-ink">{formatPriceCents(booking.priceCents, locale)}</dd>
            </div>
            {booking.status !== 'REQUESTED' && booking.paymentMode ? (
              <div className="flex justify-between gap-4">
                <dt className="text-vtk-muted">{en ? 'Payment' : 'Betaling'}</dt>
                <dd className="text-right font-medium text-vtk-ink">
                  {paid
                    ? en ? 'Paid' : 'Betaald'
                    : booking.paymentMode === 'ONLINE'
                      ? en ? 'Online, still to pay' : 'Online, nog te betalen'
                      : en ? 'On site' : 'Ter plaatse'}
                </dd>
              </div>
            ) : null}
          </dl>

          {booking.status === 'REQUESTED' ? (
            <p className="mt-4 text-sm leading-6 text-vtk-muted">
              {en
                ? 'The Logistics team reviews your request and assigns a driver on approval.'
                : 'Het team van Logistiek bekijkt je aanvraag en wijst bij goedkeuring een chauffeur toe.'}
            </p>
          ) : null}

          {betaling && paid ? (
            <p className="mt-4 rounded-lg border border-vtk-yellow-dark/40 bg-vtk-yellow/20 px-3 py-2 text-sm font-medium text-vtk-ink">
              {en ? 'Your payment succeeded. Have a good trip!' : 'Je betaling is gelukt. Goede rit!'}
            </p>
          ) : null}

          {isOwner &&
          (booking.status === 'APPROVED' || booking.status === 'COMPLETED') &&
          booking.paymentMode === 'ONLINE' &&
          booking.priceCents !== null &&
          !paid ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <PayButton target="van" id={booking.id} amountLabel={formatPriceCents(booking.priceCents, locale)} locale={locale} />
            </div>
          ) : null}

          {/* V2: bijrijders mogen ook achteraf nog, en niet enkel door de
              aanvrager: wie er meerijdt is vaak pas de dag voordien bekend, en
              vaak bij iemand anders van dezelfde post. Vandaar `canEdit` op wie
              de rit mag zien en niet enkel op de eigenaar. */}
          {booking.status === 'REQUESTED' || booking.status === 'APPROVED' ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <TripHelpers
                bookingId={booking.id}
                helpers={booking.helpers.map((helper) => ({
                  ...helper,
                  // Een gekozen lid: zijn nummer enkel voor het team en de chauffeur.
                  phone: helperPhoneFor(helper, {
                    manages: canManage(session),
                    driver: booking.driverId === session.user.id,
                    typed: true,
                  }),
                }))}
                legacyNote={booking.helpersNote}
                canEdit
                locale={locale}
                pickMembers={pickMembers}
              />
              <div className="mt-4 empty:hidden">
                <TripShift
                  bookingId={booking.id}
                  trip={{
                    status: booking.status,
                    startAt: booking.startAt.toISOString(),
                    endAt: booking.endAt.toISOString(),
                  }}
                  shifts={shifts}
                  canCreate={canCreateShift}
                  groupName={booking.group ? (en ? booking.group.nameEn : booking.group.nameNl) : null}
                  shiftUrl={SHIFT_URL}
                  locale={locale}
                />
              </div>
            </div>
          ) : null}

          {/* Aanpassen mag ook na de goedkeuring (T5); die valt dan wel weg. Niet
              meer zodra er betaald is of de rit gereden werd. */}
          {isOwner &&
          !paid &&
          (booking.status === 'REQUESTED' || booking.status === 'APPROVED') ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <EditTripForm
                bookingId={booking.id}
                approved={booking.status === 'APPROVED'}
                locale={locale}
                initial={{
                  startAt: toDatetimeLocalValue(booking.startAt),
                  endAt: toDatetimeLocalValue(booking.endAt),
                  purpose: booking.purpose,
                  destination: booking.destination ?? '',
                  pickupAddress: booking.pickupAddress ?? '',
                }}
              />
            </div>
          ) : null}

          {cancellable ? (
            <div className="mt-5 border-t border-vtk-navy/10 pt-4">
              <CancelButton
                label={en ? 'Cancel trip' : 'Rit annuleren'}
                dialogTitle={en ? 'Cancel trip?' : 'Rit annuleren?'}
                dialogDescription={
                  en
                    ? 'Your request lapses and the time slot becomes free again. This cannot be undone; you can always request a new trip.'
                    : 'Je aanvraag vervalt en het tijdslot komt weer vrij. Dit kan je niet ongedaan maken; een nieuwe rit aanvragen kan altijd.'
                }
                action={cancelVanBookingAction.bind(null, booking.id)}
                locale={locale}
              />
            </div>
          ) : null}
        </aside>
      </div>
    </PageShell>
  );
}
