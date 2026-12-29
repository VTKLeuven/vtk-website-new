import { RequestList, type RequestListParams } from '@/app/beheer/aanvragen/request-list';

export const metadata = { title: 'Aanvragen Theokot' };

/** Aanvragen voor materiaal van het Theokot; dezelfde lijst als die van Logistiek. */
export default async function BeheerTheokotAanvragenPage({
  searchParams,
}: {
  searchParams: Promise<RequestListParams>;
}) {
  return <RequestList kind="theokot" params={await searchParams} />;
}
