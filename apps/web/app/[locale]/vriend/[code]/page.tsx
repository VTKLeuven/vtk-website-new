import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";

import { acceptFriendLinkAction } from "@/app/actions/friends";
import Link from "@/components/ui/Link";
import type { AppFriendError, AppFriendInvite } from "@/lib/app-api/contract";
import { FriendCodeError, friendInvite } from "@/lib/burgieclan/friends";
import { hasLocale } from "@/lib/locale";
import { getCurrentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "VTK",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const PROBLEMS: Record<AppFriendError, { nl: string; en: string }> = {
  CODE_INVALID: { nl: "Deze link werkt niet (meer). Vraag een nieuwe.", en: "This link does not work (anymore). Ask for a new one." },
  CODE_EXPIRED: { nl: "Deze link is vervallen. Vraag een nieuwe.", en: "This link has expired. Ask for a new one." },
  OWN_CODE: { nl: "Dit is je eigen link. Stuur hem naar je vrienden.", en: "This is your own link. Send it to your friends." },
  TOO_MANY_FRIENDS: { nl: "Je hebt het maximum aantal vrienden.", en: "You have reached the maximum number of friends." },
  // Enkel bij verzoeken in de app; een link geeft ze niet.
  TOO_MANY_REQUESTS: { nl: "Je hebt te veel open verzoeken.", en: "You have too many open requests." },
  REQUEST_NOT_FOUND: { nl: "Dat verzoek bestaat niet meer.", en: "That request no longer exists." },
};

const PRIMARY = "rounded-full bg-[color:var(--ink)] px-6 py-3 font-semibold text-[color:var(--paper)]";
const SECONDARY = "rounded-full border border-[color:var(--ink)] px-6 py-3 font-semibold text-[color:var(--ink)]";

/**
 * De vriendenlink uit de app (Kalender › Planning › Vrienden), voor in een
 * groepschat. Op een telefoon met de app opent de knop het scherm daar; zonder app
 * kan wie ingelogd is het hier bevestigen. Openen alleen doet niets: wie vrienden
 * wordt, deelt ook zijn eigen lessenrooster, en een link wordt ook geopend door de
 * voorvertoning van een chatapp.
 */
export default async function FriendLinkPage({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale, code } = await params;
  if (!hasLocale(locale)) notFound();
  const nl = locale === "nl";
  const base = nl ? "" : "/en";
  const session = await getCurrentSession();

  let invite: AppFriendInvite | null = null;
  let problem: AppFriendError | null = null;
  try {
    invite = await friendInvite(session?.user.id ?? null, code);
  } catch (error) {
    if (!(error instanceof FriendCodeError)) throw error;
    problem = error.code;
  }
  // Wie niet ingelogd is, kan iedereen zijn: dan enkel de voornaam.
  const name = session ? invite?.name : invite?.name.trim().split(/\s+/)[0];

  return (
    <div className="vtk-design">
      <section className="mx-auto flex max-w-xl flex-col items-center gap-6 px-5 py-16 text-center">
        <Image src="/app-icon.png" alt="" width={96} height={96} className="rounded-[22px] shadow-lg" priority />
        {problem || !invite ? (
          <h1 className="text-2xl font-bold tracking-tight">{PROBLEMS[problem ?? "CODE_INVALID"][nl ? "nl" : "en"]}</h1>
        ) : invite.alreadyFriends ? (
          <div className="space-y-3">
            <h1 className="text-3xl font-bold tracking-tight">
              {nl ? `Jij en ${name} zijn vrienden` : `You and ${name} are friends`}
            </h1>
            <p className="text-[color:var(--body)]">
              {nl
                ? "Jullie zien elkaars lessenrooster in de VTK-app, onder Kalender, en elkaars studietijd onder Studies."
                : "You see each other's timetable in the VTK app, under Calendar, and each other's study time under Studies."}
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              <h1 className="text-3xl font-bold tracking-tight">
                {nl ? `Vriend worden met ${name}?` : `Become friends with ${name}?`}
              </h1>
              <p className="text-[color:var(--body)]">
                {nl
                  ? "Jullie zien dan elkaars lessenrooster, studietijd en examens in de VTK-app. Je kan dat daar altijd stoppen."
                  : "You will see each other's timetable, study time and exams in the VTK app. You can stop this there at any time."}
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
              <a href={`vtk://kalender/vrienden?link=${encodeURIComponent(code)}`} className={PRIMARY}>
                {nl ? "Openen in de VTK-app" : "Open in the VTK app"}
              </a>
              {session ? (
                <form action={acceptFriendLinkAction} className="contents">
                  <input type="hidden" name="code" value={code} />
                  <input type="hidden" name="locale" value={locale} />
                  <button type="submit" className={SECONDARY}>
                    {nl ? "Hier vriend worden" : "Become friends here"}
                  </button>
                </form>
              ) : (
                <Link href={`${base}/inloggen?next=${encodeURIComponent(`${base}/vriend/${code}`)}`} className={SECONDARY}>
                  {nl ? "Inloggen op de site" : "Log in on the website"}
                </Link>
              )}
            </div>
            <Link href={`${base}/app`} className="text-[color:var(--muted)] underline">
              {nl ? "Nog geen app? Download ze" : "No app yet? Download it"}
            </Link>
          </>
        )}
      </section>
    </div>
  );
}
