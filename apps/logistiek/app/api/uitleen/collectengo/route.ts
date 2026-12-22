import { maintenanceSecret } from '@/lib/payments';
import { pollCollectEnGo } from '@/lib/collectengo/poll';
import { bearerMatches } from '@/lib/bearer';

export const runtime = 'nodejs';

/**
 * Haalt de nieuwe Collect&Go-mails op. Wordt periodiek aangeroepen door de
 * `collectengo-worker` (curl-loop in infra/docker-compose.yml).
 *
 * Bewust een eigen endpoint naast `api/uitleen/maintenance`: die draait elke
 * minuut voor de betalingen, en een mailbox die blijft hangen mag die
 * reconciliatie niet meesleuren.
 *
 * Staat er geen bron aan (geen IMAP in de omgeving, Gmail niet aangezet in het
 * beheer), dan is dat een gewone 200 met `disabled`: de worker draait altijd,
 * want of Gmail aan staat, beslist het team in het beheer en niet de omgeving.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = maintenanceSecret();
  if (!secret) return new Response('maintenance disabled', { status: 503 });
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return new Response('forbidden', { status: 403 });
  }

  const result = await pollCollectEnGo();
  if (result.sources.length === 0) return Response.json({ disabled: true });
  return Response.json(result);
}
