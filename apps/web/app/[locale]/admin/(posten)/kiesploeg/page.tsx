import { notFound } from "next/navigation";
import { prisma } from "@vtk/db";
import { currentWorkingYear } from "@vtk/auth";
import type { Locale } from "@vtk/i18n";
import { hasLocale } from "@/lib/locale";
import { requirePermission } from "@/lib/session";
import { getGoogleStatus } from "@/lib/google/config";
import { renderAddress } from "@/lib/google/addresses";
import { KiesploegAdmin, type KiesploegRow } from "./KiesploegAdmin";

/**
 * Kiesploegbeheer: de opkomende ploeg met haar eigen posten, haar eigen
 * adressen en haar accounts zonder Gmail.
 *
 * Zie docs/design-decisions.md, "De kiesploeg is een aparte structuur" en
 * "Kiesploegaccounts zonder Gmail". Kort: dit zijn niet de praesidiumposten,
 * de ploeg bestaat maanden vóór haar werkingsjaar, ze mailt vanaf haar
 * privéadressen, en haar leden worden op 15 juli vanzelf volwaardig.
 */
export default async function AdminKiesploeg({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: localeParam } = await params;
  if (!hasLocale(localeParam)) notFound();
  const locale: Locale = localeParam;
  const nl = locale === "nl";
  await requirePermission("kiesploeg.manage");

  const [kiesploegen, status] = await Promise.all([
    prisma.kiesploeg.findMany({
      orderBy: { workingYear: "desc" },
      select: {
        id: true,
        code: true,
        workingYear: true,
        formalName: true,
        informalName: true,
        active: true,
        accountTemplate: true,
        listTemplate: true,
        teamTemplate: true,
        orgUnitPath: true,
        transitionedAt: true,
        posts: {
          orderBy: { order: "asc" },
          select: { id: true, code: true, name: true, isG5: true },
        },
        members: {
          orderBy: { user: { name: "asc" } },
          select: {
            id: true,
            postId: true,
            role: true,
            function: true,
            forwardTo: true,
            aliasEmail: true,
            aliasRemovedAt: true,
            keepAccount: true,
            user: {
              select: {
                id: true,
                name: true,
                googleEmail: true,
                googleAccountState: true,
              },
            },
          },
        },
      },
    }),
    getGoogleStatus(),
  ]);

  const domain = status.domain ?? "vtk.be";
  const year = currentWorkingYear();

  // Wie een post heeft in het werkingsjaar van elke ploeg: dat beslist op 15
  // juli tussen volwaardig en geschorst.
  const years = [...new Set(kiesploegen.map((k) => k.workingYear))];
  const memberIds = [...new Set(kiesploegen.flatMap((k) => k.members.map((m) => m.user.id)))];
  const [postRows, praesidiumYears] = await Promise.all([
    memberIds.length
      ? prisma.groupMembership.findMany({
          where: { year: { in: years }, userId: { in: memberIds } },
          select: { userId: true, year: true },
        })
      : [],
    prisma.groupMembership.groupBy({
      by: ["year"],
      where: { year: { in: years }, group: { type: "PRAESIDIUM" } },
      _count: { _all: true },
    }),
  ]);
  const hasPost = new Set(postRows.map((r) => `${r.userId}:${r.year}`));
  const postsEntered = new Set(praesidiumYears.map((r) => r.year));
  const dateFmt = new Intl.DateTimeFormat(nl ? "nl-BE" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const rows: KiesploegRow[] = kiesploegen.map((k) => ({
    id: k.id,
    code: k.code,
    workingYear: k.workingYear,
    formalName: k.formalName,
    informalName: k.informalName,
    accountTemplate: k.accountTemplate,
    listTemplate: k.listTemplate,
    teamTemplate: k.teamTemplate,
    orgUnitPath: k.orgUnitPath,
    teamEmail: renderAddress(k.teamTemplate, { code: k.code }, domain),
    addressMap: {
      href: `/api/admin/kiesploeg/${k.id}/address-map`,
      // Dezelfde regel als het bestand (`addressMapMembers`): wie zonder Gmail
      // in de OU van de ploeg staat.
      ready: k.members.filter((m) => m.user.googleAccountState === "NO_GMAIL" && m.forwardTo).length,
      missing: k.members
        .filter((m) => m.user.googleAccountState === "NO_GMAIL" && !m.forwardTo)
        .map((m) => m.user.name),
    },
    active: k.active,
    /** Nog niet aangetreden of net aangetreden: dan staat het blok open. */
    current: k.workingYear >= year,
    tookOffice: k.workingYear <= year,
    transitionedLabel: k.transitionedAt ? dateFmt.format(k.transitionedAt) : null,
    postsEntered: postsEntered.has(k.workingYear),
    posts: k.posts.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      isG5: p.isG5,
      // Het adres dat de knop "standaardlijsten aanmaken" zou opleveren, zodat
      // je de sjabloonvorm ziet voor je hem gebruikt.
      listEmail: renderAddress(k.listTemplate, { code: k.code, post: p.code }, domain),
    })),
    members: k.members.map((m) => ({
      id: m.id,
      userId: m.user.id,
      name: m.user.name,
      postId: m.postId,
      role: m.role,
      function: m.function,
      forwardTo: m.forwardTo,
      googleEmail: m.user.googleEmail,
      accountState: m.user.googleAccountState,
      aliasEmail: m.aliasEmail,
      aliasRemoved: Boolean(m.aliasRemovedAt),
      hasPostInYear: hasPost.has(`${m.user.id}:${k.workingYear}`),
      keepAccount: m.keepAccount,
    })),
  }));

  return (
    <KiesploegAdmin
      nl={nl}
      rows={rows}
      domain={domain}
      configured={status.configured}
      nextWorkingYear={currentWorkingYear() + 1}
      accountsHref={`${nl ? "" : "/en"}/admin/groepsadressen/accounts`}
    />
  );
}
