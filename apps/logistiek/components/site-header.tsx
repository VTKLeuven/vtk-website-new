import Image from 'next/image';
import Link from '@vtk/ui/link';
import { canManage, canUseTestLogin, getSession } from '@/lib/session';
import { copy, getLocale } from '@/lib/i18n';
import { bezettingOpensPlanning } from '@/lib/uitleen-server';
import { HeaderMenu } from './header-menu';
import { LanguageSwitcher } from './language-switcher';
import { ProfileMenu } from './profile-menu';
import { ThemeToggle } from './theme-toggle';

const MAIN_URL = process.env.VTK_MAIN_URL || 'https://vtk.be';

function AnonymousUserIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="8" r="3.25" />
      <path d="M6.5 19.25v-.5c0-2.35 2.02-4.25 5.5-4.25s5.5 1.9 5.5 4.25v.5" />
    </svg>
  );
}

/* Zelfde visuele en structurele header als vtk.be, met navigatie die specifiek
   is voor de uitleendienst. */
export async function SiteHeader() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  const t = copy[locale];
  // Op een testomgeving verwijst de login naar de test-picker in plaats van naar
  // de KU Leuven-login op de hoofdsite; enkel voor wie er iets mee kan, anders is
  // het een menu-item dat 404 geeft. Zie lib/session.ts.
  const testMode = await canUseTestLogin();
  // Wie logistiek beheert, kan "Transportplanning" de planning in het beheer
  // laten openen (Beheer › Instellingen). Enkel de link verandert: de
  // ledenweergave blijft bereikbaar, en de planning linkt er zelf naartoe.
  const planningShortcut =
    session && canManage(session) ? await bezettingOpensPlanning(session.user.id) : false;
  const publicUrl = process.env.LOGISTIEK_PUBLIC_URL || 'https://logistiek.vtk.be';
  const loginHref = testMode
    ? '/test-login'
    : `${MAIN_URL}/inloggen?next=${encodeURIComponent(publicUrl)}`;

  const navLabel = locale === 'nl' ? 'Hoofdnavigatie' : 'Main navigation';
  const links: Array<{ href: string; label: string; match?: string[] }> = [
    { href: '/materiaal', label: t.navMaterial },
    { href: '/vervoer', label: t.navVan },
    // Voor iedereen: zonder login toont de pagina enkel voertuig, dag en uur,
    // dus ook wie niet ingelogd is, ziet of de kar vrij is.
    { href: planningShortcut ? '/beheer/vervoer/week' : '/vervoer/planning', label: t.navPlanning },
    ...(session && session.groups.length > 0 ? [{ href: '/flesserke', label: t.navFlesserke }] : []),
    // Het depot van de provincie (D14): naast flesserke, en net als flesserke
    // enkel voor wie bij een post, werkgroep of jaarwerking hoort.
    ...(session && session.groups.length > 0 ? [{ href: '/depot', label: t.navDepot }] : []),
    // Eén ingang voor wat van jou is (M13): aanvragen, evenementen, ritten en
    // beschikbaarheid zijn tabbladen op de pagina zelf (`lib/my-tabs.ts` beslist
    // welke je ziet). Aanvragen heeft elk ingelogd lid, dus daar opent "Mijn".
    ...(session
      ? [{ href: '/reservaties', label: t.navMine, match: ['/reservaties', '/evenementen', '/ritten'] }]
      : []),
  ];

  return (
    <header className="vtk-site-header">
      <div className="nav-inner">
        <Link href="/" className="brand" aria-label="VTK Logistiek, startpagina">
          <Image
            src="/vtk-logo.png"
            alt=""
            width={1152}
            height={650}
            className="brand-logo-img"
            priority
          />
        </Link>

        {/* Breed scherm: de links in de kop. Smal (< 860 px, `side`): één menuknop. */}
        <div className="nav-links-shell">
          <nav className="nav-links" aria-label={navLabel}>
            {links.map((link) => (
              <Link key={link.href} href={link.href}>
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="nav-right">
          <HeaderMenu
            links={links}
            labels={{
              open: locale === 'nl' ? 'Menu' : 'Menu',
              close: locale === 'nl' ? 'Sluiten' : 'Close',
              nav: navLabel,
            }}
          />
          <ThemeToggle label={t.themeToggle} />
          <LanguageSwitcher locale={locale} />
          {session ? (
            <ProfileMenu
              name={session.user.name}
              canManage={canManage(session)}
              mainUrl={MAIN_URL}
              testLoginHref={testMode ? '/test-login' : undefined}
              labels={{
                mainSite: t.profileMainSite,
                manage: t.navManage,
                testLogin: locale === 'nl' ? 'Wissel test-gebruiker' : 'Switch test user',
              }}
            />
          ) : (
            <a
              href={loginHref}
              aria-label={t.signIn}
              title={t.signIn}
              className="nav-login"
            >
              <AnonymousUserIcon className="h-[1.125rem] w-[1.125rem]" />
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
