import Image from 'next/image';
import Link from '@vtk/ui/link';
import { ButtonLink } from '@/components/kit';
import { copy, getLocale } from '@/lib/i18n';
import { getPublicCopy } from '@/lib/public-copy';
import { canUseTestLogin } from '@/lib/session';

const MAIN_URL = process.env.VTK_MAIN_URL || 'https://vtk.be';

/* Sessies zijn gedeeld via het .vtk.be-cookie: na inloggen op de hoofdsite is
   het lid hier meteen ook ingelogd. */
type LoginVariant =
  | 'default'
  | 'material'
  | 'item'
  | 'reservations'
  | 'reservation'
  | 'van'
  | 'trip'
  | 'trips'
  | 'flesserke'
  | 'manage';

const VARIANT_KEY = {
  default: 'loginDefault',
  material: 'loginMaterial',
  item: 'loginItem',
  reservations: 'loginReservations',
  reservation: 'loginReservation',
  van: 'loginVan',
  trip: 'loginTrip',
  trips: 'loginTrips',
  flesserke: 'loginFlesserke',
  manage: 'loginManage',
} as const;

export async function LoginGate({
  variant = 'default',
  returnTo,
}: {
  variant?: LoginVariant;
  returnTo?: string;
}) {
  const locale = await getLocale();
  const t = copy[locale];
  // Specifieke context-boodschap per variant; de generieke 'default' komt uit de
  // beheerbare copy (getPublicCopy), zodat het team de openingszin kan aanpassen.
  const content = await getPublicCopy(locale);
  const message = variant === 'default' ? content.loginLead : t[VARIANT_KEY[variant]];
  // Op een testomgeving stuurt de login-knop naar de test-picker; anders naar de
  // KU Leuven-login op de hoofdsite. In de gegrendelde stand is er hier nog geen
  // sessie om rechten op te toetsen, dus valt hij vanzelf terug op de echte
  // login: precies wat je wil op dev.vtk.be.
  const publicUrl = process.env.LOGISTIEK_PUBLIC_URL || 'https://logistiek.vtk.be';
  const destination = returnTo
    ? `${publicUrl}${returnTo.startsWith('/') ? returnTo : `/${returnTo}`}`
    : publicUrl;
  const loginHref = (await canUseTestLogin())
    ? '/test-login'
    : `${MAIN_URL}/inloggen?next=${encodeURIComponent(destination)}`;
  return (
    <main className="logistics-auth mx-auto grid w-full flex-1 place-items-center px-5 py-12">
      <section className="logistics-auth-panel w-full max-w-xl">
        <div className="flex items-center gap-3 min-[360px]:gap-4">
          <Image src="/VTK.png" alt="" width={660} height={777} className="h-14 w-auto" />
          <div>
            <h1 className="text-[24px] min-[360px]:text-[28px] font-semibold leading-tight tracking-[-0.03em] text-vtk-ink">{t.loginTitle}</h1>
            <p className="text-sm text-vtk-muted">{t.loginKicker}</p>
          </div>
        </div>
        <p className="mt-6 mb-5 leading-7 text-vtk-body">{message}</p>
        <ButtonLink href={loginHref} icon="person">
          {t.loginAction}
        </ButtonLink>
        {/* De bezetting van de voertuigen mag je zonder login zien; dat is net
            waarvoor die pagina bestaat, dus hoort de weg erheen hier te staan. */}
        {variant === 'van' ? (
          <p className="mt-4 text-sm text-vtk-muted">
            <Link
              href="/vervoer/planning"
              className="font-semibold text-vtk-navy underline decoration-vtk-yellow underline-offset-4"
            >
              {locale === 'en' ? 'When is a vehicle free?' : 'Wanneer is een voertuig vrij?'}
            </Link>{' '}
            {locale === 'en' ? 'can be viewed without logging in.' : 'kan je zonder login bekijken.'}
          </p>
        ) : null}
      </section>
    </main>
  );
}
