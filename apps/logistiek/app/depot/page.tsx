import { redirect } from 'next/navigation';
import { catalogSourceHref } from '@/lib/catalog-entry';

/**
 * Het depot van de provincie had een eigen pagina (D14) en staat nu in
 * /materiaal, als bron "Depot" boven de zoekbalk (D15). Een oude link of
 * bladwijzer komt daar terecht, met het artikel uit `?artikel=` nog altijd in
 * de aanvraag.
 */
export default async function DepotPage({ searchParams }: { searchParams: Promise<{ artikel?: string | string[] }> }) {
  const { artikel } = await searchParams;
  redirect(catalogSourceHref('depot', typeof artikel === 'string' ? artikel : null));
}
