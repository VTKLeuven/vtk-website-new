import { redirect } from 'next/navigation';
import { ownerOfReservation } from '@/lib/owner-access';
import { requestTitle } from '@/lib/page-title';
import { theokotRequestHref } from '@/lib/request-href';
import { RequestDetail } from './request-detail';

type Params = { params: Promise<{ id: string }>; searchParams: Promise<{ lijst?: string }> };

export async function generateMetadata({ params }: Params) {
  return requestTitle((await params).id);
}

/** Een materiaalaanvraag bij Logistiek. */
export default async function BeheerAanvraagDetailPage({ params, searchParams }: Params) {
  const [{ id }, { lijst }] = await Promise.all([params, searchParams]);
  // Een link die niet weet van wie de aanvraag is (een conflict, een evenement),
  // wijst naar hier. Voor de rechtencheck: wie enkel het Theokot beheert, mag
  // deze pagina niet openen, maar die waarnaar ze doorstuurt wel.
  if ((await ownerOfReservation(id)) === 'THEOKOT') redirect(theokotRequestHref(id));
  // Aangeroepen en niet als element: een doorverwijzing (een aanvraag met enkel
  // flesserke) gebeurt dan op de pagina zelf, voor er iets gerenderd is.
  return RequestDetail({ id, lijst, owner: 'LOGISTIEK' });
}
