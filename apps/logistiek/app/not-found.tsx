import { ButtonLink, Empty } from '@/components/kit';
import { PageShell } from '@/components/page-shell';
import { getLocale } from '@/lib/i18n';

/* Zonder dit bestand valt een 404 terug op het ingebouwde scherm van Next, en
   dat zet zijn eigen `body { background: #fff }` met zwarte tekst neer. In de
   donkere modus werd dat een wit blad onder een donkere kop, en het is meteen de
   enige pagina van de site zonder paginakop. */
export default async function NotFound() {
  const en = (await getLocale()) === 'en';

  return (
    <PageShell title={en ? 'This page does not exist' : 'Deze pagina bestaat niet'}>
      <Empty
        action={
          <ButtonLink href="/" icon="back">
            {en ? 'To the equipment service' : 'Naar de uitleendienst'}
          </ButtonLink>
        }
      >
        {en
          ? 'It may have been moved or removed. Should it be here? Mail '
          : 'Ze is misschien verplaatst of verwijderd. Hoort ze er te zijn? Mail '}
        <a
          href="mailto:logistiek@vtk.be"
          className="font-semibold text-vtk-ink underline decoration-vtk-yellow decoration-2 underline-offset-4"
        >
          logistiek@vtk.be
        </a>
        .
      </Empty>
    </PageShell>
  );
}
