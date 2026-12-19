import { RequestList, type RequestListParams } from '@/app/beheer/aanvragen/request-list';

export const metadata = { title: 'Flesserke-aanvragen' };

/**
 * Aanvragen met flesserke (M4). Dezelfde lijst als die van materiaal, met enkel
 * de aanvragen die flesserke bevatten; een gemengde aanvraag staat in beide.
 */
export default async function BeheerFlesserkeAanvragenPage({
  searchParams,
}: {
  searchParams: Promise<RequestListParams>;
}) {
  return <RequestList kind="flesserke" params={await searchParams} />;
}
