import { requireManage } from '@/lib/session';
import { adminRequestTemplates, depotCatalogue, getCatalog } from '@/lib/uitleen-server';
import { loodsCatalogToEntries, type CatalogSource } from '@/lib/catalog-entry';
import { TemplatesManager } from './templates-manager';

export const metadata = { title: 'Sjablonen' };

export default async function BeheerSjablonenPage() {
  await requireManage();
  // Dezelfde catalogus als het aanvraagformulier: enkel actieve items uit de
  // loods, per categorie, en het depot van de provincie zonder wat verdween
  // (D15). Een sjabloon dat naar een gearchiveerd item of een verdwenen artikel
  // wijst, zou toch overgeslagen worden. Geen prijzen van de provincie.
  const [templates, catalog, depot] = await Promise.all([adminRequestTemplates(), getCatalog(), depotCatalogue()]);
  const sources: CatalogSource[] = [
    { key: 'loods', categories: loodsCatalogToEntries(catalog) },
    { key: 'depot', categories: depot },
  ];
  return <TemplatesManager templates={templates} sources={sources} />;
}
