import 'server-only';

import { collectEnGoImapConfig, pollCollectEnGoMailbox, type PollResult } from './imap';
import { pollCollectEnGoGmail } from './gmail';

/**
 * Eén ronde over elke bron die aan staat: IMAP (`COLLECTENGO_IMAP_*` in de
 * omgeving) en Gmail (aangezet in /beheer/collectengo). Gewoonlijk staat er
 * maar één aan; staan ze allebei aan, dan houdt de Message-ID dezelfde mail
 * tegen. `sources` is leeg wanneer er niets aan staat.
 */
export async function pollCollectEnGo(): Promise<PollResult & { sources: Array<'IMAP' | 'GMAIL'> }> {
  const result: PollResult & { sources: Array<'IMAP' | 'GMAIL'> } = {
    fetched: 0,
    created: 0,
    replaced: 0,
    skipped: 0,
    errors: [],
    sources: [],
  };
  const add = (part: PollResult) => {
    result.fetched += part.fetched;
    result.created += part.created;
    result.replaced += part.replaced;
    result.skipped += part.skipped;
    result.errors.push(...part.errors);
  };

  if (collectEnGoImapConfig()) {
    result.sources.push('IMAP');
    add(await pollCollectEnGoMailbox());
  }
  const gmail = await pollCollectEnGoGmail();
  if (!gmail.disabled) {
    result.sources.push('GMAIL');
    add(gmail);
  }
  return result;
}
