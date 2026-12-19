import { RequestList, type RequestListParams } from './request-list';

export const metadata = { title: 'Materiaalaanvragen' };

/** Aanvragen met materiaal; flesserke heeft een eigen lijst (M4). */
export default async function BeheerAanvragenPage({ searchParams }: { searchParams: Promise<RequestListParams> }) {
  return <RequestList kind="material" params={await searchParams} />;
}
