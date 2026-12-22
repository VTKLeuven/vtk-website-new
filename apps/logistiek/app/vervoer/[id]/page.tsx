import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { cancelVanBookingAction } from '@/app/actions/uitleen';
import { TripHelpers } from '@/components/trip-helpers';
import { TripShift } from '@/components/trip-shift';
import { mayCreateTripShift } from '@/lib/bijrijdshift';
import { EditTripForm } from './edit-trip-form';
import { CancelButton } from '@/components/cancel-button';
import {
  BackLink,
  DetailGrid,
  Facts,
  LogisticsNote,
  MapsButton,
  Notice,
  People,
  Person,
  Quiet,
  RouteStops,
  Section,
  Stack,
  Who,
} from '@/components/kit';
import { LinkedText } from '@/components/linked-text';
import { LoginGate } from '@/components/login-gate';
import { MarkSeen } from '@/components/mark-seen';
import { PageShell } from '@/components/page-shell';
import { PayButton } from '@/components/pay-button';
import { HeadStatus, vehicleIcon, vehicleName } from '@/components/request-rows';
import { VanStatusBadge } from '@/components/status-badge';
import { reconcilePayments } from '@/lib/payments';
import { getLocale } from '@/lib/i18n';
import { canManage, getSession } from '@/lib/session';
import { formatBrusselsDay, formatPriceCents, helperPhoneFor, toDatetimeLocalValue, tripHoursLabel } from '@/lib/uitleen';
import {
  hasSucceededPayment,
  postMemberNames,
  teamEditsForTransport,
  tripShifts,
  vanBookingForMember,
} from '@/lib/uitleen-server';
import { localizedTitle } from '@/lib/page-title';

export const generateMetadata = localizedTitle({ nl: 'Ritaanvraag', en: 'Trip request' });

/** Zoals `Block` uit de kit, maar met een h2: hier staat er geen kop tussen de paginatitel en dit. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="kit-block">
      <h2 className="kit-block-title">{title}</h2>
      {children}
    </div>
  );
}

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

  const open = booking.status === 'REQUESTED' || booking.status === 'APPROVED';
  // Aanpassen mag ook na de goedkeuring (T5); die valt dan wel weg. Niet meer
  // zodra er betaald is of de rit gereden werd.
  const editable = isOwner && !paid && open;
  const pay =
    isOwner &&
    (booking.status === 'APPROVED' || booking.status === 'COMPLETED') &&
    booking.paymentMode === 'ONLINE' &&
    booking.priceCents !== null &&
    !paid;
  const groupName = booking.group ? (en ? booking.group.nameEn : booking.group.nameNl) : null;

  return (
    <PageShell
      kicker={<BackLink href="/reservaties">{en ? 'My requests' : 'Mijn aanvragen'}</BackLink>}
      title={booking.purpose}
      action={
        <HeadStatus>
          <VanStatusBadge status={booking.status} locale={locale} />
        </HeadStatus>
      }
    >
      {/* Zie de reservatiedetail: het merkteken "Gewijzigd" verdwijnt zodra je
          de rit zelf bekeken hebt (R5). */}
      {isOwner ? <MarkSeen target="transport" id={booking.id} /> : null}

      <Stack>
        {betaling && paid ? (
          <Notice tone="success" icon="check" role="status" title={en ? 'Your payment succeeded.' : 'Je betaling is gelukt.'}>
            {en ? 'Have a good trip!' : 'Goede rit!'}
          </Notice>
        ) : null}
        {pay ? (
          <Notice
            icon="euro"
            title={en ? 'Still to pay' : 'Nog te betalen'}
            action={
              <PayButton
                target="van"
                id={booking.id}
                amountLabel={formatPriceCents(booking.priceCents, locale)}
                locale={locale}
              />
            }
          >
            {en ? 'Logistics approved this trip.' : 'Logistiek keurde deze rit goed.'}
          </Notice>
        ) : null}

        {/* Wat Logistiek aan de aanvraag veranderde (F6.11): bovenaan, want een
            goedkeuring met andere uren valt anders niet op. */}
        {teamChanges.length > 0 || booking.adminNote ? (
          <LogisticsNote locale={locale}>
            {teamChanges.length > 0 ? (
              <span className="block font-semibold">
                {en ? 'Logistics changed your request' : 'Logistiek paste je aanvraag aan'}
              </span>
            ) : null}
            {teamChanges.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
            {booking.adminNote ? (
              <span className="block">
                <LinkedText text={booking.adminNote} locale={locale} />
              </span>
            ) : null}
          </LogisticsNote>
        ) : null}

        {/* Een rit van een collega uit je post: zichtbaar, niet van jou. */}
        {!isOwner ? (
          <Notice tone="info" size="small" icon="person">
            {en
              ? `Requested by ${booking.user.name} for your post. You can see it; changing or cancelling stays with the requester.`
              : `Aangevraagd door ${booking.user.name} voor jouw post. Je kan ze bekijken; aanpassen of annuleren blijft bij de aanvrager.`}
          </Notice>
        ) : booking.status === 'REQUESTED' ? (
          <Quiet>
            {en
              ? 'The Logistics team reviews your request and assigns a driver on approval.'
              : 'Het team van Logistiek bekijkt je aanvraag en wijst bij goedkeuring een chauffeur toe.'}
          </Quiet>
        ) : null}

        <Section>
          <div className="grid gap-6">
            <Facts
              items={[
                {
                  icon: 'clock',
                  label: en ? 'When' : 'Wanneer',
                  value: formatBrusselsDay(booking.startAt, locale),
                  note: tripHoursLabel(booking.startAt, booking.endAt, locale),
                },
                {
                  icon: vehicleIcon(booking.vehicle),
                  label: en ? 'Vehicle' : 'Voertuig',
                  value: vehicleName(booking.vehicle, locale),
                },
                groupName
                  ? { icon: 'people', label: en ? 'On behalf of' : 'Namens', value: groupName }
                  : null,
                {
                  icon: 'euro',
                  label: en ? 'Price' : 'Prijs',
                  value: formatPriceCents(booking.priceCents, locale),
                  note:
                    booking.status !== 'REQUESTED' && booking.paymentMode
                      ? paid
                        ? en ? 'Paid' : 'Betaald'
                        : booking.paymentMode === 'ONLINE'
                          ? en ? 'Online, still to pay' : 'Online, nog te betalen'
                          : en ? 'Pay on site' : 'Ter plaatse te betalen'
                      : undefined,
                },
              ]}
            />
            {/* Dezelfde kolommen als een opengeklapte rit op "Mijn ritten". */}
            <div className="border-t border-vtk-navy/10 md:pt-5">
              <DetailGrid>
                <Part title="Route">
                  <RouteStops pickup={booking.pickupAddress} destination={booking.destination} en={en} />
                  <MapsButton pickup={booking.pickupAddress} destination={booking.destination} />
                </Part>
                <Part title={en ? 'People' : 'Mensen'}>
                  {booking.driver ? (
                    <People>
                      <Person name={booking.driver.name} role={en ? 'Driver' : 'Chauffeur'} en={en} />
                    </People>
                  ) : (
                    <Who
                      en={en}
                      label={en ? 'Driver' : 'Chauffeur'}
                      empty={
                        open
                          ? en ? 'No driver yet' : 'Nog geen chauffeur'
                          : en ? 'No driver' : 'Geen chauffeur'
                      }
                    />
                  )}
                  {/* V2: bijrijders mogen ook achteraf nog, en niet enkel door de
                      aanvrager: wie er meerijdt is vaak pas de dag voordien bekend, en
                      vaak bij iemand anders van dezelfde post. Vandaar `canEdit` op wie
                      de rit mag zien en niet enkel op de eigenaar. */}
                  {open ? (
                    <>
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
                        variant="people"
                        locale={locale}
                        pickMembers={pickMembers}
                      />
                      <div className="empty:hidden">
                        <TripShift
                          bookingId={booking.id}
                          trip={{
                            status: booking.status,
                            startAt: booking.startAt.toISOString(),
                            endAt: booking.endAt.toISOString(),
                          }}
                          shifts={shifts}
                          canCreate={canCreateShift}
                          groupName={groupName}
                          shiftUrl={SHIFT_URL}
                          locale={locale}
                        />
                      </div>
                    </>
                  ) : null}
                </Part>
                {booking.memberNote ? (
                  <Part title={!isOwner ? (en ? 'Note' : 'Nota') : en ? 'Your note' : 'Jouw nota'}>
                    <p className="text-sm leading-6 text-vtk-body">
                      <LinkedText text={booking.memberNote} locale={locale} />
                    </p>
                  </Part>
                ) : null}
              </DetailGrid>
            </div>
          </div>
        </Section>

        {editable || cancellable ? (
          <div className="flex flex-wrap items-start gap-3 [&>div]:mb-4 [&>div]:min-w-0 [&>div]:basis-full">
            {editable ? (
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
            ) : null}
            {cancellable ? (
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
            ) : null}
          </div>
        ) : null}
      </Stack>
    </PageShell>
  );
}
