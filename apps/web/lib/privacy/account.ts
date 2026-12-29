import { randomUUID } from "node:crypto";
import { prisma } from "@vtk/db";
import { deleteObject } from "@vtk/storage";
import { removeStudyWall } from "@/lib/app-api/studyGroups";
import { enqueueBotTask } from "@/lib/discord/botQueue";
import { removeDiscordRoles } from "@/lib/discord/pocAccess";
import { rolePayload } from "@/lib/discord/roleCatalog";

/**
 * A data-subject export deliberately excludes credentials, session tokens,
 * password hashes, ticket access tokens and payment-provider secrets.
 */
export async function exportUserData(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      firstName: true,
      lastName: true,
      email: true,
      rNumber: true,
      rNumberFromKul: true,
      discordId: true,
      discordUsername: true,
      discordRoleIds: true,
      discordVerifiedAt: true,
      discordChosenRoles: true,
      discordChosenChannels: true,
      firwStudent: true,
      firwStudentChangedAt: true,
      emailVerified: true,
      avatarKey: true,
      locale: true,
      active: true,
      onboardedAt: true,
      noKot: true,
      street: true,
      houseNumber: true,
      bus: true,
      postalCode: true,
      city: true,
      homeStreet: true,
      homeHouseNumber: true,
      homeBus: true,
      homePostalCode: true,
      homeCity: true,
      birthDate: true,
      personalEmail: true,
      phone: true,
      defaultIban: true,
      emailPreference: true,
      mailCategories: true,
      // Hoort in de inzage: het is een gegeven over dit lid (wanneer en waar het
      // zijn toestemming voor Career gaf), niet enkel een teller voor ons.
      careerOptInAt: true,
      careerOptInSource: true,
      studyYears: true,
      studyProgrammes: true,
      isStudent: true,
      notAtFaculty: true,
      notStudying: true,
      academicStaffRole: true,
      internationalStudent: true,
      sideEntrant: true,
      alumni: true,
      graduationYear: true,
      wasInVtk: true,
      alumniMailOptIn: true,
      honoraryMember: true,
      calendarOnlyMyAudiences: true,
      studyConfirmedYear: true,
      // Wanneer en via welk scherm het lid zijn studie bevestigde, en wat het met
      // de Career-vraag deed: een gegeven over dit lid, net als de herkomst hierboven.
      studyConfirmations: {
        select: {
          year: true,
          via: true,
          confirmedAt: true,
          careerBefore: true,
          careerAsked: true,
          careerChosen: true,
          studyYears: true,
          studyProgrammes: true,
        },
        orderBy: { year: "asc" },
      },
      createdAt: true,
      updatedAt: true,
      memberships: {
        select: {
          role: true,
          year: true,
          titleNl: true,
          titleEn: true,
          group: { select: { code: true, nameNl: true, nameEn: true } },
        },
      },
      roles: {
        select: {
          year: true,
          role: { select: { code: true, nameNl: true, nameEn: true } },
        },
      },
      participatingShifts: {
        select: {
          payedOut: true,
          rewardPaid: true,
          shift: {
            select: { name: true, startTime: true, endTime: true, location: true },
          },
        },
      },
      theokotOrders: {
        select: {
          status: true,
          totalCents: true,
          createdAt: true,
          session: { select: { date: true } },
          voucherRedemption: { select: { amount: true, createdAt: true } },
          lines: {
            select: {
              quantity: true,
              unitPriceCents: true,
              sessionItem: { select: { nameNl: true, nameEn: true } },
            },
          },
        },
      },
      uitleenReservations: {
        select: {
          status: true,
          pickupDate: true,
          returnDate: true,
          memberNote: true,
          totalPriceCents: true,
          totalDepositCents: true,
          paymentMode: true,
          createdAt: true,
          lines: {
            select: {
              itemName: true,
              quantity: true,
              unitPriceCents: true,
              unitDepositCents: true,
            },
          },
        },
      },
      uitleenTransport: {
        select: {
          status: true,
          startAt: true,
          endAt: true,
          purpose: true,
          pickupAddress: true,
          destination: true,
          memberNote: true,
          priceCents: true,
          createdAt: true,
        },
      },
      ticketOrders: {
        select: {
          reference: true,
          buyerName: true,
          buyerEmail: true,
          locale: true,
          status: true,
          currency: true,
          subtotalCents: true,
          discountCents: true,
          totalCents: true,
          refundedCents: true,
          termsAcceptedAt: true,
          termsVersion: true,
          paidAt: true,
          createdAt: true,
          event: { select: { titleNl: true, titleEn: true, startsAt: true } },
          items: {
            select: {
              ticketTypeName: true,
              attendeeName: true,
              attendeeEmail: true,
              totalCents: true,
              answers: {
                select: { questionLabel: true, value: true },
              },
            },
          },
          payments: {
            select: {
              provider: true,
              status: true,
              amountCents: true,
              currency: true,
              succeededAt: true,
              createdAt: true,
            },
          },
          refunds: {
            select: {
              status: true,
              amountCents: true,
              reason: true,
              createdAt: true,
            },
          },
        },
      },
      // Inzendingen op formulieren zijn persoonsgegevens, dus ze horen in de
      // export. Enkel de eigen antwoorden: de interne notitie en de beoordelaar
      // zijn werkinformatie van de kring, geen gegevens van de betrokkene.
      formEntries: {
        select: {
          status: true,
          locale: true,
          submitterName: true,
          submitterEmail: true,
          submittedAt: true,
          createdAt: true,
          form: { select: { slug: true, titleNl: true, titleEn: true } },
          answers: {
            select: {
              fieldCode: true,
              valueText: true,
              valueNumber: true,
              valueDate: true,
              valueBool: true,
              valueOptions: true,
              field: { select: { labelNl: true, labelEn: true } },
            },
          },
          uploads: { select: { originalName: true, sizeBytes: true, createdAt: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      // Lesbezoeken die dit lid ingelogd aanvroeg. Zoals bij de formulieren
      // enkel wat het zelf indiende en de uitkomst die het ook per mail krijgt;
      // de mails naar de docent zijn werkinformatie van Onderwijs.
      requestedLesbezoeken: {
        select: {
          status: true,
          startsAt: true,
          subject: true,
          teacherNote: true,
          course: true,
          audience: true,
          teacherEmail: true,
          requesterName: true,
          requesterEmail: true,
          requesterPhone: true,
          reviewNote: true,
          createdAt: true,
          organisation: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      },
      doorLogs: {
        select: {
          at: true,
          rNumber: true,
          cardName: true,
          method: true,
          result: true,
          reason: true,
          offline: true,
        },
        orderBy: { at: "desc" },
      },
      doorShortcutTokens: {
        select: {
          label: true,
          expiresAt: true,
          lastUsedAt: true,
          revokedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  const ticketOrders = user.ticketOrders.map((order) => ({
    ...order,
    items: order.items.map((item) => {
      const belongsToSubject =
        item.attendeeEmail === user.email || item.attendeeName === user.name;
      return belongsToSubject
        ? item
        : {
            ...item,
            attendeeName: "Third party (redacted)",
            attendeeEmail: null,
            answers: [],
          };
    }),
  }));

  // De rondes van de 24 urenloop hangen niet aan het account maar aan het
  // r-nummer (zie `UrenloopLap`); ze horen toch bij deze persoon.
  const urenloopLaps = user.rNumber
    ? await prisma.urenloopLap.findMany({
        where: { rNumber: user.rNumber },
        select: { year: true, startedAt: true, endedAt: true, timeMs: true, raining: true },
        orderBy: { startedAt: "asc" },
      })
    : [];

  const app = await exportAppData(userId);

  return {
    generatedAt: new Date().toISOString(),
    controller: "VTK — it@vtk.be",
    notice:
      "Credentials, secrets, session tokens and ticket access tokens are excluded. Structured third-party attendee details are redacted; contact it@vtk.be for a reviewed access response covering unstructured records.",
    user: { ...user, ticketOrders, urenloopLaps, app },
  };
}

/**
 * Wat de app over dit lid bewaart: samen blokken, Spelen, vrienden en de planning,
 * meldingen en het toestel. Pushtokens staan er niet in, net zoals de andere
 * tokens. Van een vriend of een tegenstander enkel de naam die je in de app ook
 * ziet.
 */
async function exportAppData(userId: string) {
  const own = { where: { userId } };
  const [
    studyProfile,
    studySessions,
    studyBuilds,
    studyItems,
    studyFreeDays,
    studyAchievements,
    studyVisitorFinds,
    studyGroups,
    studyNudges,
    studyExams,
    studyExamWishes,
    studyExamRecalls,
    studyNotes,
    studyRuinCarts,
    studyWallPixels,
    quizAttempts,
    gameScores,
    gameDuels,
    gameProfile,
    friendships,
    friendRequests,
    friendLessons,
    personalItems,
    pushDevices,
    notificationPreferences,
    installs,
  ] = await Promise.all([
    prisma.studyProfile.findUnique({
      where: { userId },
      select: {
        dailyGoalMinutes: true,
        weeklyGoalMinutes: true,
        subjects: true,
        coins: true,
        avatar: true,
        theme: true,
        landmark: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.studySession.findMany({
      ...own,
      select: {
        subject: true,
        subjectHidden: true,
        startedAt: true,
        endedAt: true,
        pausedSeconds: true,
        pauses: true,
        seconds: true,
        endedReason: true,
        locked: true,
        focusSeconds: true,
        breakSeconds: true,
        manualBreaks: true,
        landmark: true,
      },
      orderBy: { startedAt: "asc" },
    }),
    prisma.studyBuild.findMany({
      ...own,
      select: {
        building: true,
        mode: true,
        startedAt: true,
        endedAt: true,
        seconds: true,
        completed: true,
        coins: true,
        tasks: true,
        clearedAt: true,
      },
      orderBy: { startedAt: "asc" },
    }),
    prisma.studyItem.findMany({ ...own, select: { item: true, price: true, createdAt: true } }),
    prisma.studyFreeDay.findMany({ ...own, select: { date: true, price: true, createdAt: true } }),
    prisma.studyAchievement.findMany({ ...own, select: { key: true, achievedAt: true } }),
    prisma.studyVisitorFind.findMany({ ...own, select: { key: true, date: true, coins: true } }),
    prisma.studyGroupMember.findMany({
      ...own,
      select: { role: true, joinedAt: true, group: { select: { name: true, weeklyGoalMinutes: true } } },
    }),
    prisma.studyNudge.findMany({
      where: { OR: [{ fromId: userId }, { toId: userId }] },
      select: { kind: true, fromId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    // De kopie van je examens uit je blokkalender, met wie je succes wenste.
    prisma.studyExam.findMany({
      ...own,
      select: {
        subjectLabel: true,
        date: true,
        time: true,
        wishes: { select: { message: true, createdAt: true, from: { select: { name: true } } } },
      },
      orderBy: { date: "asc" },
    }),
    prisma.studyExamWish.findMany({
      where: { fromId: userId },
      select: { message: true, createdAt: true, exam: { select: { subjectLabel: true, date: true } } },
      orderBy: { createdAt: "asc" },
    }),
    // Vragen die je na een examen instuurde; de tekst staat hier enkel tot Burgieclan ze heeft.
    prisma.studyExamRecall.findMany({
      ...own,
      select: { courseId: true, date: true, questions: true, delivered: true, coins: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    // Wat je op een eiland achterliet of kreeg, de karren puin die je nam, en wat je op een muur tekende.
    prisma.studyNote.findMany({
      where: { OR: [{ fromId: userId }, { toId: userId }] },
      select: { fromId: true, kind: true, text: true, drawing: true, flower: true, createdAt: true, removedAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.studyRuinCart.findMany({ ...own, select: { createdAt: true }, orderBy: { createdAt: "asc" } }),
    prisma.studyWallPixel.findMany({
      ...own,
      select: { groupId: true, x: true, y: true, color: true, placedAt: true },
      orderBy: { placedAt: "asc" },
    }),
    prisma.spelQuizAttempt.findMany({
      ...own,
      select: { date: true, correct: true, startedAt: true, finishedAt: true },
      orderBy: { date: "asc" },
    }),
    prisma.spelScore.findMany({ ...own, select: { game: true, week: true, score: true, achievedAt: true } }),
    prisma.spelDuel.findMany({
      where: { OR: [{ challengerId: userId }, { opponentId: userId }] },
      select: {
        game: true,
        challengerId: true,
        challengerScore: true,
        opponentScore: true,
        createdAt: true,
        playedAt: true,
        challenger: { select: { name: true } },
        opponent: { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.spelProfile.findUnique({ where: { userId }, select: { hiddenFromEveryone: true } }),
    prisma.planningFriendship.findMany({
      where: { OR: [{ userAId: userId }, { userBId: userId }] },
      select: {
        userAId: true,
        createdAt: true,
        userA: { select: { name: true } },
        userB: { select: { name: true } },
      },
    }),
    prisma.planningFriendRequest.findMany({
      where: { OR: [{ fromId: userId }, { toId: userId }] },
      select: {
        fromId: true,
        createdAt: true,
        declinedAt: true,
        from: { select: { name: true } },
        to: { select: { name: true } },
      },
    }),
    prisma.planningFriendLesson.findMany({
      ...own,
      select: { course: true, weekday: true, start: true, location: true, weekly: true, createdAt: true },
    }),
    prisma.planningPersonalItem.findMany({
      ...own,
      select: { title: true, location: true, note: true, date: true, allDay: true, start: true, end: true },
      orderBy: { date: "asc" },
    }),
    prisma.appPushDevice.findMany({
      ...own,
      select: { platform: true, appVersion: true, createdAt: true, lastSeenAt: true },
    }),
    prisma.appNotificationPreference.findMany({ ...own, select: { topic: true, enabled: true, updatedAt: true } }),
    prisma.appInstall.findMany({
      ...own,
      select: {
        platform: true,
        osVersion: true,
        deviceModel: true,
        appVersion: true,
        locale: true,
        pushEnabled: true,
        firstSeenAt: true,
        lastSeenAt: true,
      },
    }),
  ]);

  return {
    study: {
      profile: studyProfile,
      sessions: studySessions,
      buildings: studyBuilds,
      purchases: studyItems,
      freeDays: studyFreeDays,
      achievements: studyAchievements,
      visitorFinds: studyVisitorFinds,
      groups: studyGroups.map(({ group, ...membership }) => ({ ...membership, ...group })),
      messages: studyNudges.map(({ fromId, ...nudge }) => ({
        ...nudge,
        direction: fromId === userId ? "sent" : "received",
      })),
      exams: studyExams,
      luckWishesSent: studyExamWishes,
      examQuestions: studyExamRecalls,
      islandNotes: studyNotes.map(({ fromId, ...note }) => ({ direction: fromId === userId ? "sent" : "received", ...note })),
      rubbleCarts: studyRuinCarts,
      wallPixels: studyWallPixels,
    },
    games: {
      quizzes: quizAttempts,
      scores: gameScores,
      hiddenFromEveryone: gameProfile?.hiddenFromEveryone ?? false,
      challenges: gameDuels.map(({ challengerId, challenger, opponent, ...duel }) => ({
        ...duel,
        role: challengerId === userId ? "challenger" : "opponent",
        against: (challengerId === userId ? opponent : challenger).name,
      })),
    },
    friends: friendships.map((friendship) => ({
      name: (friendship.userAId === userId ? friendship.userB : friendship.userA).name,
      since: friendship.createdAt,
    })),
    friendRequests: friendRequests.map(({ fromId, from, to, ...request }) => ({
      ...request,
      direction: fromId === userId ? "sent" : "received",
      with: (fromId === userId ? to : from).name,
    })),
    planning: { personalItems, friendLessons },
    devices: { installs, pushDevices, notificationPreferences },
  };
}

/**
 * De objectopslag deed niet mee. Bewust een eigen fout: dit is geen kapotte
 * query maar een dienst die er even of blijvend niet is, en het scherm hoort
 * daar iets anders over te zeggen. De S3-client gooit hier een `AggregateError`
 * met een lege `message` en de echte reden in `code` (`ECONNREFUSED`,
 * `AccessDenied`), dus die wordt hier bijgehouden in plaats van weggegooid.
 */
export class StorageUnavailableError extends Error {
  constructor(
    readonly key: string,
    override readonly cause: unknown,
  ) {
    super(`De objectopslag kon ${key} niet verwijderen`);
    this.name = "StorageUnavailableError";
  }
}

/** Eén bestand wissen, met een fout die zegt dat het de opslag was. */
async function removeObject(key: string): Promise<void> {
  try {
    await deleteObject(key);
  } catch (err) {
    throw new StorageUnavailableError(key, err);
  }
}

/**
 * Remove authentication and current-membership data and replace the user with a
 * stable tombstone. Transaction/payment records remain referentially intact but
 * directly identifying fields are scrubbed.
 */
export async function eraseUserData(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true, name: true, avatarKey: true, rNumber: true, discordId: true, discordRoleIds: true, discordVerifiedAt: true },
  });
  const tombstone = randomUUID();
  const deletedEmail = `deleted+${tombstone}@vtk.invalid`;

  // Fail before changing the database if object storage is unavailable, so the
  // request can be retried and the object key is not lost in a tombstone.
  if (user.avatarKey) await removeObject(user.avatarKey);

  // Formulierinzendingen gaan volledig weg in plaats van geanonimiseerd te
  // worden. Bij een ticketbestelling volstaat het de identiteit te strippen,
  // want de rij zelf is een financieel record; bij een formulier zitten de
  // persoonsgegevens juist in de antwoorden, en een vrije tekst met een naam
  // erin blijft dan gewoon staan. Zie docs/design-decisions.md.
  const formUploads = await prisma.formFileUpload.findMany({
    where: { entry: { submittedById: userId } },
    select: { storageKey: true },
  });
  for (const upload of formUploads) await removeObject(upload.storageKey);

  await prisma.$transaction(
    async (tx) => {
      const orders = await tx.ticketOrder.findMany({
        where: { buyerUserId: userId },
        select: { id: true },
      });
      const orderIds = orders.map((order) => order.id);

      await tx.session.deleteMany({ where: { userId } });
      await tx.account.deleteMany({ where: { userId } });
      await tx.verification.deleteMany({ where: { identifier: user.email } });
      await tx.groupMembership.deleteMany({ where: { userId } });
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.pocRepresentative.deleteMany({ where: { userId } });
      // Google Workspace: rechtstreeks in een groepsadres, in een kiesploeg, en
      // de aanvragen en koppelingen van werkgroepaccounts. Het account in Google
      // zelf blijft: dat is van de kring, niet van deze rij.
      await tx.mailGroupExtra.deleteMany({ where: { userId } });
      await tx.kiesploegMember.deleteMany({ where: { userId } });
      await tx.werkgroepAccount.deleteMany({ where: { userId } });
      await tx.userDashboardTilePref.deleteMany({ where: { userId } });
      await tx.dashboardTile.deleteMany({ where: { userId } });
      await tx.shiftParticipant.deleteMany({ where: { userId } });
      // Shiftenoverzicht praesidium: een bijnaam en een nummer uit het
      // overzicht van een shiftenlijst zijn persoonsgegevens die enkel via
      // deze persoon bestaan. Op de lijsten zelf blijft de naam staan zoals
      // ze in de spreadsheet stond, maar niet meer gekoppeld aan het account.
      await tx.praesidiumShiftAlias.deleteMany({ where: { userId } });
      await tx.praesidiumShiftContact.deleteMany({ where: { userId } });
      await tx.praesidiumShiftExemption.deleteMany({ where: { userId } });
      await tx.praesidiumShiftListName.updateMany({
        where: { userId },
        data: { userId: null, status: "IGNORED", source: "MANUAL" },
      });
      // Een vakje dat met de hand aan deze persoon gegeven was, telt voor
      // niemand: de naam erin wees net naar iemand anders.
      await tx.praesidiumShiftCellOverride.updateMany({ where: { userId }, data: { userId: null } });
      await tx.ticketEventUserGrant.deleteMany({ where: { userId } });
      await tx.formUserGrant.deleteMany({ where: { userId } });

      // De quota van geschrapte inzendingen komen weer vrij; anders blijft een
      // gewist account een plaats bezetten die niemand meer kan innemen.
      const ownEntries = await tx.formEntry.findMany({
        where: { submittedById: userId },
        select: { id: true, formId: true, status: true, answers: { select: { valueOptions: true } } },
      });
      for (const entry of ownEntries) {
        if (entry.status !== "SUBMITTED") continue;
        for (const code of entry.answers.flatMap((answer) => answer.valueOptions)) {
          await tx.formFieldOption.updateMany({
            where: { formId: entry.formId, code, quotaUsed: { gt: 0 } },
            data: { quotaUsed: { decrement: 1 }, version: { increment: 1 } },
          });
        }
      }
      await tx.formEntry.deleteMany({ where: { submittedById: userId } });
      await tx.formEntry.updateMany({ where: { reviewerId: userId }, data: { reviewerId: null } });
      await tx.formAuditLog.updateMany({
        where: { actorUserId: userId },
        data: { actorUserId: null, ipAddress: null, metadata: { purged: true } },
      });
      await tx.doorAccessGrant.deleteMany({ where: { userId } });
      // De User-rij blijft als anonieme tombstone bestaan, dus een FK-cascade zou
      // deze credentials niet opruimen. Verwijder ze expliciet vóór anonimisering.
      await tx.doorShortcutToken.deleteMany({ where: { userId } });
      // Om dezelfde reden: een persoonlijke feed-URL blijft anders werken en zou de
      // agenda van een gewist account aan de houder van de link blijven tonen.
      await tx.calendarFeedToken.deleteMany({ where: { userId } });
      // Net zo: een openstaande vriendenlink mag niemand meer aan deze rij koppelen.
      await tx.planningFriendLink.deleteMany({ where: { userId } });
      // Bevestigings- en herstellinks per mail: een openstaande link zou na het
      // wissen nog altijd een wachtwoord op deze rij kunnen zetten.
      await tx.accountEmailToken.deleteMany({ where: { userId } });
      // "Ik kom naar dit evenement" hangt aan een persoon, en bij een
      // alumni-evenement staat er mogelijk een naam van hem publiek op de site.
      // Een tombstone hoort daar niet meer in te staan.
      await tx.calendarEventInterest.deleteMany({ where: { userId } });
      // En de sporen van de mails over die interesses: welke evenementen iemand
      // volgde, hoort niet aan een tombstone te blijven hangen.
      await tx.calendarEventSignupMail.deleteMany({ where: { userId } });
      // De bevestigingen dragen een momentopname van studiejaar en richting; aan
      // een tombstone hoort die niet meer te hangen. De tellingen van die rondes
      // zakken daardoor met één, en dat is de prijs van een echte verwijdering.
      await tx.studyConfirmation.deleteMany({ where: { userId } });

      // De app (december 2026): samen blokken, Spelen, vrienden, de eigen planning,
      // meldingen en toestellen. Ook hier doet de cascade niets, want de rij blijft
      // staan. Een groep gaat zoals bij uitstappen: wie er als laatste in zat, neemt
      // ze mee, en anders gaat ze naar wie er het langst in zit.
      const groups = await tx.studyGroupMember.findMany({ where: { userId }, select: { groupId: true } });
      await tx.studyGroupMember.deleteMany({ where: { userId } });
      for (const { groupId } of groups) {
        const next = await tx.studyGroupMember.findFirst({
          where: { groupId },
          orderBy: { joinedAt: "asc" },
          select: { userId: true },
        });
        if (!next) {
          await tx.studyGroup.delete({ where: { id: groupId } });
          await removeStudyWall(tx, groupId);
        } else {
          const moved = await tx.studyGroup.updateMany({
            where: { id: groupId, ownerId: userId },
            data: { ownerId: next.userId },
          });
          if (moved.count > 0) {
            await tx.studyGroupMember.updateMany({ where: { groupId, userId: next.userId }, data: { role: "owner" } });
          }
        }
      }
      await tx.studyGroup.updateMany({ where: { ownerId: userId }, data: { ownerId: null } });
      await tx.studyNudge.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } });
      await tx.studyRuinCart.deleteMany({ where: { userId } });
      await tx.studyWallMember.deleteMany({ where: { userId } });
      // Wat dit lid op een muur tekende, blijft van de groep, zonder naam.
      await tx.studyWallPixel.updateMany({ where: { userId }, data: { userId: null } });
      await tx.studySession.deleteMany({ where: { userId } });
      await tx.studyBuild.deleteMany({ where: { userId } });
      await tx.studyItem.deleteMany({ where: { userId } });
      await tx.studyFreeDay.deleteMany({ where: { userId } });
      await tx.studyExamWish.deleteMany({ where: { fromId: userId } });
      await tx.studyExam.deleteMany({ where: { userId } });
      await tx.studyExamRecall.deleteMany({ where: { userId } });
      await tx.studyAchievement.deleteMany({ where: { userId } });
      await tx.studyVisitorFind.deleteMany({ where: { userId } });
      await tx.studyProfile.deleteMany({ where: { userId } });
      // Wat je op een ander zijn eiland achterliet en wat er op het jouwe staat: een
      // briefje en een tekening zijn je eigen woorden en lijnen.
      await tx.studyNote.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } });
      await tx.spelQuizAttempt.deleteMany({ where: { userId } });
      await tx.spelScore.deleteMany({ where: { userId } });
      await tx.spelProfile.deleteMany({ where: { userId } });
      await tx.spelAlmadle.deleteMany({ where: { userId } });
      await tx.spelAttempt.deleteMany({ where: { userId } });
      await tx.spelDuel.deleteMany({ where: { OR: [{ challengerId: userId }, { opponentId: userId }] } });
      // De lessen die vrienden van dit lid overnamen, gaan mee met de vriendschap.
      await tx.planningFriendLesson.deleteMany({ where: { userId } });
      await tx.planningFriendship.deleteMany({ where: { OR: [{ userAId: userId }, { userBId: userId }] } });
      await tx.planningFriendRequest.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } });
      await tx.planningPersonalItem.deleteMany({ where: { userId } });
      await tx.appPushDevice.deleteMany({ where: { userId } });
      await tx.appNotificationPreference.deleteMany({ where: { userId } });
      await tx.calendarCategoryFollow.deleteMany({ where: { userId } });
      await tx.calendarWeekMail.deleteMany({ where: { userId } });
      // Het gebruik van de app blijft meetellen in de statistieken, maar niet meer
      // onder deze persoon.
      await tx.appInstall.updateMany({ where: { userId }, data: { userId: null } });
      await tx.appSession.updateMany({ where: { userId }, data: { userId: null } });
      await tx.appAction.updateMany({ where: { userId }, data: { userId: null } });

      // De rondes blijven tellen voor de ploeg en de plaatsen van de anderen,
      // maar niet meer onder dit r-nummer: een nieuwe account met hetzelfde
      // r-nummer zou ze anders opnieuw zien.
      if (user.rNumber) {
        await tx.urenloopLap.updateMany({
          where: { rNumber: user.rNumber },
          data: { rNumber: null, runnerKey: `anon-${tombstone}` },
        });
      }
      await tx.doorAccessLog.updateMany({
        where: { userId },
        data: { userId: null, rNumber: null, cardName: null, reason: null },
      });
      await tx.ticketAuditLog.updateMany({
        where: { actorUserId: userId },
        data: { actorUserId: null, ipAddress: null, metadata: { purged: true } },
      });
      await tx.ticketScanLog.updateMany({
        where: { scannerUserId: userId },
        data: { scannerUserId: null },
      });

      if (orderIds.length > 0) {
        await tx.ticketOrder.updateMany({
          where: { id: { in: orderIds } },
          data: {
            buyerUserId: null,
            buyerName: "Deleted user",
            buyerEmail: deletedEmail,
            requestFingerprint: null,
          },
        });
        await tx.ticketOrderItem.updateMany({
          where: {
            orderId: { in: orderIds },
            OR: [{ attendeeEmail: user.email }, { attendeeName: user.name }],
          },
          data: { attendeeName: "Deleted attendee", attendeeEmail: null },
        });
        // De rekening om een Bancontact-betaling met de hand op terug te
        // storten. Een terugbetaling die nog openstond, moet dan opnieuw via
        // "Rekeningnummer ophalen".
        await tx.ticketPayment.updateMany({
          where: { orderId: { in: orderIds } },
          data: { refundIban: null, refundAccountName: null },
        });
        await tx.ticketOutboxMessage.updateMany({
          where: { orderId: { in: orderIds } },
          data: { recipient: null, payload: { purged: true }, lastError: null },
        });
      }

      // Tickets die iemand anders kocht en naar dit account overdroeg: de
      // deelnemer op dat ticket is deze persoon, en de mail van de overdracht
      // ging naar haar adres.
      const heldItems = await tx.ticketOrderItem.findMany({
        where: { ticket: { is: { holderUserId: userId } } },
        select: { id: true },
      });
      if (heldItems.length > 0) {
        await tx.ticketOrderItem.updateMany({
          where: { id: { in: heldItems.map((item) => item.id) } },
          data: { attendeeName: "Deleted attendee", attendeeEmail: null, rNumber: null },
        });
        await tx.ticketOutboxMessage.updateMany({
          where: { type: "TICKET_TRANSFERRED", recipient: user.email },
          data: { recipient: null, payload: { purged: true }, lastError: null },
        });
      }

      await tx.theokotOrder.updateMany({
        where: { userId },
        data: { statusNote: null },
      });
      await tx.theokotBan.updateMany({
        where: { userId },
        data: { reason: "Anonymised account", note: null, active: false },
      });
      await tx.uitleenReservation.updateMany({
        where: { userId },
        data: { memberNote: null, adminNote: null },
      });
      await tx.uitleenTransportBooking.updateMany({
        where: { userId },
        data: {
          purpose: "Anonymised booking",
          pickupAddress: null,
          destination: null,
          memberNote: null,
          adminNote: null,
        },
      });

      // Een lopende ban van de studentendiscord blijft gelden na het wissen,
      // anders is een account wissen de manier om ze te omzeilen. Wat overblijft
      // is het Discord-id en een HMAC van het r-nummer, zonder link naar deze rij.
      if (user.discordId) await tx.discordApproval.deleteMany({ where: { discordId: user.discordId } });
      // Zoals bij loskoppelen: zonder VTK-account geen toegang meer. Wie nooit
      // geverifieerd was (bestaande leden), houdt die.
      if (user.discordId && user.discordVerifiedAt) {
        await enqueueBotTask({ kind: "SYNC_ROLES", discordId: user.discordId, payload: rolePayload(false, []) }, tx);
      }
      await tx.discordBan.updateMany({ where: { userId }, data: { userId: null, discordUsername: null } });

      await tx.user.update({
        where: { id: userId },
        data: {
          name: "Deleted user",
          firstName: null,
          lastName: null,
          email: deletedEmail,
          rNumber: null,
          rNumberFromKul: false,
          discordId: null,
          discordUsername: null,
          discordRoleIds: { set: [] },
          discordVerifiedAt: null,
          discordApprovedById: null,
          discordChosenRoles: { set: [] },
          discordChosenChannels: { set: [] },
          firwStudent: false,
          firwStudentChangedAt: null,
          emailVerified: false,
          // Markeert de rij als tombstone in plaats van als gedeactiveerd lid, zodat
          // gebruikerslijsten hem kunnen wegfilteren zonder ook echte inactieve
          // leden te verbergen.
          deletedAt: new Date(),
          avatarKey: null,
          image: null,
          locale: "NL",
          active: false,
          isSuperAdmin: false,
          onboardedAt: null,
          noKot: false,
          street: null,
          houseNumber: null,
          bus: null,
          postalCode: null,
          city: null,
          homeStreet: null,
          homeHouseNumber: null,
          homeBus: null,
          homePostalCode: null,
          homeCity: null,
          birthDate: null,
          personalEmail: null,
          phone: null,
          defaultIban: null,
          emailPreference: "UNIVERSITY",
          mailCategories: { set: [] },
          // De herkomst van de Career-opt-in hangt aan die opt-in; met de
          // categorieën verdwijnt ze mee.
          careerOptInAt: null,
          careerOptInSource: null,
          studyYears: { set: [] },
          studyProgrammes: { set: [] },
          isStudent: false,
          notAtFaculty: false,
          notStudying: false,
          academicStaffRole: null,
          internationalStudent: false,
          sideEntrant: false,
          alumni: false,
          graduationYear: null,
          wasInVtk: false,
          alumniMailOptIn: false,
          // Ook de eretitel: een tombstone hoort geen toegang meer te geven tot
          // ticketsoorten die voor iedereen anders niet bestaan.
          honoraryMember: false,
          calendarOnlyMyAudiences: false,
          studyConfirmedYear: null,
        },
      });
    },
    {
      // Deze transactie doet dertig statements over evenveel tabellen. Prisma's
      // standaard van vijf seconden is genoeg voor een vers account, maar niet
      // voor een lid met jaren bestellingen, tickets, formulieren en deurlogs:
      // dan sluit de transactie halverwege en faalt het verwijderen met een
      // fout die niets uitlegt. Ruim genomen; ze draait hoogstens een paar keer
      // per jaar.
      timeout: 60_000,
      maxWait: 15_000,
    },
  );

  // Na de transactie: Discord mag het wissen niet tegenhouden. De koppeling is
  // dan al weg, dus dit is de enige kans om de POC-rollen weg te halen.
  if (user.discordId) await removeDiscordRoles(user.discordId, user.discordRoleIds);
}
