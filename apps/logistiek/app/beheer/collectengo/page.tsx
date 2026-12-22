import { requireManage } from '@/lib/session';
import { collectEnGoImapConfig } from '@/lib/collectengo/imap';
import { gmailStatus } from '@/lib/collectengo/gmail';
import { collectEnGoOrders } from '@/lib/collectengo/server';
import { CollectEnGoInbox } from './collectengo-inbox';

export const metadata = { title: 'Collect&Go' };

/** Een Belgische kalenderdag als waarde voor een `<input type="date">`. */
function brusselsDateValue(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Brussels',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export default async function BeheerCollectEnGoPage() {
  await requireManage();
  const imap = collectEnGoImapConfig();
  const [orders, gmail] = await Promise.all([collectEnGoOrders(), gmailStatus()]);
  return (
    <CollectEnGoInbox
      orders={orders.map((order) => ({
        id: order.id,
        reservationNumber: order.reservationNumber,
        source: order.source,
        pickupFrom: order.pickupFrom,
        pickupPoint: order.pickupPoint,
        receivedAt: order.receivedAt,
        lineCount: order._count.lines,
        eventName: order.event?.name ?? null,
        reservation: order.reservation,
      }))}
      mailbox={imap ? { user: imap.user, mailbox: imap.mailbox } : null}
      gmail={{
        googleConfigured: gmail.googleConfigured,
        defaultMailbox: gmail.defaultMailbox,
        enabled: gmail.settings.enabled,
        mailbox: gmail.settings.mailbox,
        sinceValue: brusselsDateValue(gmail.settings.since ?? new Date()),
        since: gmail.settings.since,
        lastRunAt: gmail.state.lastRunAt,
        lastError: gmail.state.lastError,
        unreadable: gmail.state.unreadable,
      }}
    />
  );
}
