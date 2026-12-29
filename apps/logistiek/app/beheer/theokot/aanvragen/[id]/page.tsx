import { redirect } from 'next/navigation';
import { RequestDetail } from '@/app/beheer/aanvragen/[id]/request-detail';
import { ownerOfReservation } from '@/lib/owner-access';
import { requestTitle } from '@/lib/page-title';
import { materialRequestHref } from '@/lib/request-href';

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params) {
  return requestTitle((await params).id);
}

/** Een aanvraag voor materiaal van het Theokot; hetzelfde scherm als bij Logistiek. */
export default async function BeheerTheokotAanvraagPage({ params }: Params) {
  const { id } = await params;
  if ((await ownerOfReservation(id)) === 'LOGISTIEK') redirect(materialRequestHref(id));
  return RequestDetail({ id, owner: 'THEOKOT' });
}
