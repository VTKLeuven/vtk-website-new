import { requestTitle } from '@/lib/page-title';
import { RequestPrint } from '@/app/beheer/aanvragen/[id]/print/request-print';

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params) {
  return requestTitle((await params).id, 'Afdruk: ');
}

export default async function TheokotAanvraagPrintPage({ params }: Params) {
  return <RequestPrint id={(await params).id} owner="THEOKOT" />;
}
