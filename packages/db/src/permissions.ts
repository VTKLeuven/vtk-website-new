// Canonical list of permission codes. Keep in sync with seed and UI.

export const PERMISSIONS = [
  // Pages
  { code: "pages.edit", labelNl: "Toegewezen pagina's bewerken", labelEn: "Edit assigned pages", category: "pages" },
  { code: "pages.editAll", labelNl: "Alle pagina's bewerken", labelEn: "Edit all pages", category: "pages" },
  { code: "pages.manage", labelNl: "Paginastructuur beheren", labelEn: "Manage page structure", category: "pages" },
  { code: "pages.publish", labelNl: "Pagina's publiceren", labelEn: "Publish pages", category: "pages" },
  { code: "pages.delete", labelNl: "Pagina's verwijderen", labelEn: "Delete pages", category: "pages" },

  // Header
  { code: "header.manage", labelNl: "Headertabs beheren", labelEn: "Manage header tabs", category: "pages" },

  // Calendar
  { code: "calendar.create", labelNl: "Evenementen aanmaken voor eigen groep", labelEn: "Create events for own group", category: "calendar" },
  { code: "calendar.manageAll", labelNl: "Alle evenementen beheren", labelEn: "Manage all events", category: "calendar" },

  // Tickets
  { code: "tickets.create", labelNl: "Ticketevents aanmaken voor eigen groep", labelEn: "Create ticket events for own group", category: "tickets" },
  { code: "tickets.manageAll", labelNl: "Alle ticketevents beheren", labelEn: "Manage all ticket events", category: "tickets" },
  { code: "tickets.templates", labelNl: "Ticketsjablonen beheren", labelEn: "Manage ticket templates", category: "tickets" },

  // Formulieren
  { code: "forms.create", labelNl: "Formulieren aanmaken voor eigen groep", labelEn: "Create forms for own group", category: "forms" },
  { code: "forms.manageAll", labelNl: "Alle formulieren beheren", labelEn: "Manage all forms", category: "forms" },

  // Photos. Drie trappen in /admin/media, elk met wat de vorige kan erbij
  // (lib/media-album-access.ts): `upload` vult een bestaand album aan,
  // `createAlbums` maakt een nieuw album dat verborgen begint en mag het
  // bewerken zolang het verborgen is, `manageAlbums` publiceert en verwijdert.
  // `photos.upload` opent ook de algemene uploadroute (afbeeldingen voor
  // pagina's en evenementen), zoals vroeger.
  { code: "photos.upload", labelNl: "Foto's uploaden naar bestaande albums", labelEn: "Upload photos to existing albums", category: "photos" },
  { code: "photos.createAlbums", labelNl: "Albums aanmaken (zonder publiceren of verwijderen)", labelEn: "Create albums (without publishing or deleting)", category: "photos" },
  { code: "photos.manageAlbums", labelNl: "Albums beheren, publiceren en verwijderen", labelEn: "Manage, publish and delete albums", category: "photos" },

  // Users & groups
  { code: "users.search", labelNl: "Gebruikers opzoeken (user-pickers)", labelEn: "Search users (user pickers)", category: "users" },
  { code: "users.view", labelNl: "Gebruikers bekijken", labelEn: "View users", category: "users" },
  { code: "users.edit", labelNl: "Gebruikers bewerken", labelEn: "Edit users", category: "users" },
  { code: "users.bulkImport", labelNl: "Bulk gebruikers importeren", labelEn: "Bulk import users", category: "users" },
  { code: "groups.manage", labelNl: "Posten en hun rollen beheren", labelEn: "Manage posts and their roles", category: "users" },
  { code: "werkgroepen.manage", labelNl: "Werkgroepen en hun rollen beheren", labelEn: "Manage werkgroepen and their roles", category: "users" },
  // Bewust niet `werkgroepen.manage` voor de G3/G4: dat geldt voor élke
  // werkgroep en laat je elke rol aan je werkgroep hangen, ook `admin`. Dit
  // recht telt enkel in de werkgroep die het je verleent, enkel voor gewone
  // leden en enkel in het huidige werkingsjaar (lib/werkgroepMembers.ts).
  { code: "werkgroepen.manageOwnMembers", labelNl: "Leden van de eigen werkgroep toevoegen en verwijderen", labelEn: "Add and remove members of own werkgroep", category: "users" },
  // De infotekst en website op /werkgroepen. Stond open voor elk lid van de
  // werkgroep; nu enkel voor wie een rol met dit recht via die werkgroep krijgt
  // (in productie de G3/G4, via de LEADER-grant). Zelfde regel als hierboven.
  { code: "werkgroepen.editOwnInfo", labelNl: "Infotekst en website van de eigen werkgroep aanpassen", labelEn: "Edit info text and website of own werkgroep", category: "users" },
  // Jaarwerkingen (Kanweek, Halftime, ...) naast de werkgroepen, met dezelfde
  // twee rechten: alles beheren, of als verantwoordelijke de gewone leden van
  // de eigen jaarwerking (lib/werkgroepMembers.ts, dezelfde grenzen).
  { code: "jaarwerkingen.manage", labelNl: "Jaarwerkingen en hun rollen beheren", labelEn: "Manage yearly events (jaarwerkingen) and their roles", category: "users" },
  { code: "jaarwerkingen.manageOwnMembers", labelNl: "Leden van de eigen jaarwerking toevoegen en verwijderen", labelEn: "Add and remove members of own yearly event (jaarwerking)", category: "users" },
  { code: "roles.manage", labelNl: "Rollen beheren en toewijzen", labelEn: "Manage and assign roles", category: "users" },
  // Wie doet wat (/admin/wie-doet-wat): de taakverdeling binnen de posten.
  // Lezen staat los van bewerken omdat het register er is om iemand te vinden,
  // en dat moet elk praesidiumlid kunnen. `manageOwn` verdeelt de taken van je
  // eigen post(en) dit werkingsjaar, `manage` die van elke post.
  { code: "tasks.view", labelNl: "Zien wie wat doet binnen de posten", labelEn: "See who does what within the posts", category: "users" },
  { code: "tasks.manageOwn", labelNl: "Taken van de eigen post verdelen", labelEn: "Divide the tasks of your own post", category: "users" },
  { code: "tasks.manage", labelNl: "Taken van elke post verdelen", labelEn: "Divide the tasks of every post", category: "users" },

  // Mailing lists
  { code: "mailinglists.export", labelNl: "Mailinglijsten exporteren", labelEn: "Export mailing lists", category: "users" },
  // Alumni-adresboek. Bewust los van `mailinglists.export`: dat zijn de opt-in
  // nieuwsbrieven naar studenten, dit is het adresboek per lichting dat de
  // alumniwerking zelf bijhoudt, mét persoonsgegevens van mensen zonder account.
  { code: "alumni.manage", labelNl: "Alumni-adresboek beheren", labelEn: "Manage the alumni address book", category: "users" },

  // Ledenbeheer. Bewust los van `users.view`: die tab toont elk account van de
  // site, dit toont wie dit academiejaar lid is, met betaalstatus en export.
  { code: "leden.manage", labelNl: "Leden beheren", labelEn: "Manage members", category: "users" },

  // POCs
  { code: "pocs.manage", labelNl: "POC's beheren", labelEn: "Manage POCs", category: "general" },
  { code: "discord.manage", labelNl: "Discord: koppelingen en bans beheren", labelEn: "Discord: manage links and bans", category: "general" },

  // Partners
  { code: "partners.manage", labelNl: "Partners beheren", labelEn: "Manage partners", category: "general" },

  // Homepage
  { code: "home.edit", labelNl: "Homepagina bewerken", labelEn: "Edit homepage", category: "general" },

  // Announcements
  { code: "announcements.manage", labelNl: "Aankondigingen beheren", labelEn: "Manage announcements", category: "general" },

  // Nieuws-band op de homepage (mededelingen, woordje van de praeses, aan/uit)
  { code: "news.manage", labelNl: "Nieuws op de homepage beheren", labelEn: "Manage homepage news", category: "general" },

  // VTK-app (pushberichten naar de telefoons van de leden)
  { code: "app.push", labelNl: "Pushberichten sturen naar de app", labelEn: "Send push notifications to the app", category: "general" },
  { code: "openingHours.manageOwn", labelNl: "Openingsuren van eigen post beheren", labelEn: "Manage own post's opening hours", category: "general" },

  // Media page (magazines, promo videos, gallery albums)
  { code: "media.manage", labelNl: "Mediapagina beheren", labelEn: "Manage media page", category: "general" },

  // Dashboard tiles
  { code: "dashboard.manage", labelNl: "Voor iedereen tegels beheren", labelEn: "Manage tiles for everyone", category: "general" },
  { code: "dashboard.manageOwn", labelNl: "Tegels van eigen post beheren", labelEn: "Manage own post's tiles", category: "general" },

  // Short links
  { code: "shortlinks.manage", labelNl: "Verkorte links beheren", labelEn: "Manage short links", category: "general" },

  // E-mailhandtekening (de generator op /account). Die stond vroeger voor elk
  // ingelogd lid open, maar de handtekening draagt het VTK-schild én een
  // functietitel: wie er een mag genereren, hoort een post te hebben. Bewust een
  // recht en geen harde check op "zit in een praesidiumpost" (zoals ook
  // `grocomeet.reserve` er een is): de geseede rol `praesidium` draagt het, dus
  // elk praesidiumlid houdt het, en het beheer zet het per post aan in
  // /admin/roles. Zelfde patroon als `users.search`.
  { code: "signature.generate", labelNl: "E-mailhandtekening genereren", labelEn: "Generate email signature", category: "account" },

  // Shifts
  { code: "shift.edit", labelNl: "Shiften beheren", labelEn: "Manage shifts", category: "shift" },
  // `shift.edit` geldt enkel voor de shiften van je eigen praesidiumposten. Dit
  // haalt die grens weg (elke post, ook een shift zonder post) en houdt
  // `shift.edit` zelf in, zoals `pages.editAll` bij de pagina's. Zonder dit kon
  // de rol `admin` (IT, Groep 5) de shiften van andere posten niet openen: enkel
  // `User.isSuperAdmin` mocht dat, en die hangt aan geen rol.
  { code: "shift.editAll", labelNl: "Shiften van alle posten beheren", labelEn: "Manage shifts of every post", category: "shift" },
  { code: "shift.reward", labelNl: "Shiftbonnetjes beheren", labelEn: "Manage shift vouchers", category: "shift" },
  // Bonnetjes aanvaarden als betaling, met de app: de student toont zijn pas,
  // een praesidiumlid scant en tikt een bedrag in. Bewust een eigen recht en
  // geen "zit in een post": dit raakt geld aan, en het moet iemand afgenomen
  // kunnen worden zonder hem uit zijn post te zetten.
  { code: "shift.rewardRedeem", labelNl: "Bonnetjes aanvaarden als betaling (app)", labelEn: "Accept vouchers as payment (app)", category: "shift" },
  { code: "shift.ranking", labelNl: "Shiftranglijst bekijken", labelEn: "View shift rankings", category: "shift" },
  // De sjablonen zelf aanpassen: welke shiften een cantus of een verkoopdag
  // telkens nodig heeft. Bewust los van `shift.edit`: dat recht zet shiften neer
  // voor één avond, dit verandert de reeks die iederéén daarna neerzet, en één
  // sjabloon (theokot) hangt aan het automatisch bemannen van een verkoopweek.
  { code: "shift.templates", labelNl: "Shiftsjablonen beheren", labelEn: "Manage shift templates", category: "shift" },
  // Manueel extra shiften toekennen (bv. overdracht van de vorige website).
  // Bewust een eigen recht dat enkel admin-users standaard dragen.
  { code: "shift.manual", labelNl: "Manueel extra shiften toekennen", labelEn: "Manually grant extra shifts", category: "shift" },
  // Het shiftenoverzicht van het praesidium (/admin/shiftenoverzicht): de
  // shiftenlijsten van de grote evenementen opladen, per praesidiumlid tellen
  // wat het opnam, en zien wie onder het gemiddelde zit, mét gsm-nummer. Werk
  // van de vice; los van `shift.ranking`, want dit toont telefoonnummers en
  // oordeelt over het eigen praesidium.
  { code: "shift.praesidium", labelNl: "Shiftenoverzicht praesidium beheren", labelEn: "Manage the praesidium shift overview", category: "shift" },

  // Theokot (cafetaria / broodjesbar)
  { code: "theokot.manage", labelNl: "Theokot beheren (sessies, aanbod, bans, instellingen)", labelEn: "Manage Theokot (sessions, offering, bans, settings)", category: "theokot" },
  { code: "theokot.pickup", labelNl: "Theokot afhaalbalie bedienen", labelEn: "Operate Theokot pickup counter", category: "theokot" },
  // De zaal verhuren. Los van `theokot.manage`: wie de broodjes doet, hoeft de
  // verhuuraanvragen niet te zien, en wie de verhuur doet, hoeft niet aan de
  // sessies te kunnen. Bekijken en beslissen staan apart omdat een goedkeuring
  // een mail naar een huurder stuurt.
  { code: "theokot.rentals.view", labelNl: "Verhuuraanvragen en verhuurkalender bekijken", labelEn: "View rental requests and the rental calendar", category: "theokot" },
  { code: "theokot.rentals.manage", labelNl: "Verhuur beheren (beslissen, mailen, contracten en sjablonen)", labelEn: "Manage rentals (decide, email, contracts and templates)", category: "theokot" },

  // Broodjesmomenten (grocomeet en VTK Bureau)
  { code: "grocomeet.reserve", labelNl: "Broodje reserveren voor de grocomeet", labelEn: "Reserve a sandwich for the grocomeet", category: "meetings" },
  { code: "grocomeet.manage", labelNl: "Grocomeets plannen en het geldoverzicht beheren", labelEn: "Plan grocomeets and manage the payment overview", category: "meetings" },
  { code: "bureau.manage", labelNl: "Bureaus plannen, aanbod en totalen beheren", labelEn: "Plan bureaus, manage offering and totals", category: "meetings" },

  // Lesbezoeken (aankondiging bij het begin van een les)
  { code: "lesbezoeken.view", labelNl: "Lesbezoekenkalender bekijken", labelEn: "View the classroom-visit calendar", category: "lesbezoeken" },
  { code: "lesbezoeken.manage", labelNl: "Lesbezoeken goedkeuren, inplannen en organisaties beheren", labelEn: "Approve and schedule classroom visits, manage organisations", category: "lesbezoeken" },

  // PAL+ (peer assisted learning op aanvraag; PAL zelf is een infopagina en
  // heeft geen recht nodig). Eén recht voor het hele beheer: wie de aanvragen
  // beoordeelt, plant ook de sessies, houdt de vakkenlijst bij en corrigeert de
  // bonnetjes van de tutors. Zie docs/design-decisions.md ("PAL+").
  { code: "pal.manage", labelNl: "PAL+ beheren (aanvragen, sessies, vakken, tutors)", labelEn: "Manage PAL+ (requests, sessions, courses, tutors)", category: "pal" },

  // Piano (reservaties voor het lokaal in het kasteel)
  { code: "piano.manage", labelNl: "Piano beheren (uren, sluitingsdagen, reservaties)", labelEn: "Manage the piano (hours, closures, reservations)", category: "piano" },

  // 24 urenloop (start- en aankomstuur en tot wanneer de eindstand op de site blijft)
  { code: "urenloop.manage", labelNl: "24 urenloop beheren (start, aankomst en resultaten)", labelEn: "Manage the 24-hour run (start, finish and results)", category: "general" },

  // Logistiek (uitleendienst op logistiek.vtk.be)
  { code: "logistiek.manage", labelNl: "Uitleendienst beheren (inventaris, aanvragen, camionette)", labelEn: "Manage equipment rental (inventory, requests, van)", category: "logistiek" },
  // Bijrijders van elke rit aanpassen, zonder de rest van het beheer: wie de
  // bijrijders over alle posten heen regelt, hoeft daarvoor de inventaris en de
  // beslisknoppen niet te krijgen. Zie docs/design-decisions.md.
  { code: "logistiek.helpers", labelNl: "Bijrijders van elke rit aanpassen in de transportplanning", labelEn: "Edit the passengers of any trip in the transport planning", category: "logistiek" },
  // Het materiaal van het Theokot staat op dezelfde site, maar Theokot beslist er
  // zelf over. Los van `logistiek.manage`: het ene recht geeft het andere niet.
  { code: "logistiek.theokot", labelNl: "Materiaal van het Theokot uitlenen (inventaris en aanvragen)", labelEn: "Lend out Theokot equipment (inventory and requests)", category: "logistiek" },

  // Deurtoegang (KU Leuven-kaartscanner op de deur)
  { code: "door.open", labelNl: "Deur openen met studentenkaart", labelEn: "Open the door with a student card", category: "door" },
  { code: "door.remoteOpen", labelNl: "Deur openen vanaf het dashboard", labelEn: "Open the door from the dashboard", category: "door" },
  { code: "door.manage", labelNl: "Deurtoegang beheren (logs, tijdelijke toegang)", labelEn: "Manage door access (logs, temporary access)", category: "door" },

  // Fakscanner (kaartlezer aan de bar: check-ins en gratis pinten)
  { code: "fakscanner.manage", labelNl: "Fakscanner beheren (ranglijst, log, instellingen)", labelEn: "Manage the fakscanner (ranking, log, settings)", category: "fakbar" },

  // De fakbar-site zelf ('t ElixIr op haar eigen domein). Eén permissie voor het
  // hele beheer, net als `logistiek.manage` voor de uitleendienst: de
  // avondtelling, stocktelling, drankkaart, openingsuren, verhuur en foto's
  // horen bij één ploeg. Vroeger was dit een groepslidmaatschap van de post
  // FAKBAR (niet beheerbaar op de rollenpagina); met deze code hang je het aan
  // elke rol. De publieke kant van de site (drankkaart lezen, openingsuren,
  // foto's bekijken, verhuur aanvragen) vraagt geen permissie.
  { code: "fakbar.manage", labelNl: "Fakbar beheren (tellingen, kaart, uren, verhuur, foto's)", labelEn: "Manage the fakbar (counts, menu, hours, rentals, photos)", category: "fakbar" },

  // Module access flags (gate submodules via group permissions)
  { code: "modules.logistiek.access", labelNl: "Toegang tot Logistiek module", labelEn: "Access to Logistics module", category: "modules" },
  { code: "modules.cursusdienst.access", labelNl: "Toegang tot Cursusdienst module", labelEn: "Access to Course Shop module", category: "modules" },

  // SSO / OAuth Authorization Server
  { code: "oauth.client.edit", labelNl: "OAuth-clients aanmaken en bewerken", labelEn: "Create and edit OAuth clients", category: "external" },
  // MCP (AI-assistenten via OAuth)
  { code: "mcp.use", labelNl: "AI-assistenten koppelen via MCP", labelEn: "Connect AI assistants via MCP", category: "external" },

  // Wachtwoordkluis (gedeelde wachtwoorden per post, in Vaultwarden).
  // Let op: wie de kluis mag binnenlogen staat NIET hier. Dat is een
  // SSO-clientpermissie (`vault.access` in de namespace van de client), die je
  // in /admin/roles onder "Externe apps" of per post toekent. Zie docs/sso.md.
  { code: "vault.editOwn", labelNl: "Wachtwoorden van de eigen post beheren", labelEn: "Manage own post's passwords", category: "vault" },
  { code: "vault.manage", labelNl: "Wachtwoordkluis beheren (posten koppelen, synchroniseren)", labelEn: "Manage the password vault (link posts, synchronise)", category: "vault" },

  // Google Workspace: de eigen adressen van de kring (activiteiten@vtk.be, ...).
  // Bewust los van `mailinglists.export`: dat zijn de opt-in nieuwsbrieven naar
  // studenten (Brevo), dit zijn de ontvangende adressen van de posten zelf.
  { code: "mailgroups.manage", labelNl: "Groepsadressen beheren (Google Workspace)", labelEn: "Manage group addresses (Google Workspace)", category: "google" },
  // Accounts aanmaken is zwaarder dan lijsten beheren: het maakt echte
  // Workspace-accounts en verplaatst mensen tussen organisatie-eenheden.
  { code: "googleAccounts.manage", labelNl: "Google-accounts aanmaken en beheren", labelEn: "Create and manage Google accounts", category: "google" },
  { code: "kiesploeg.manage", labelNl: "Kiesploeg beheren (posten, leden, adressen)", labelEn: "Manage the kiesploeg (posts, members, addresses)", category: "google" },

  // Rekeningen (uitgaven indienen, terugbetalen en doorsturen naar de boekhouding).
  // Indienen is bewust een eigen recht en niet "iedereen die inlogt": aan een
  // rekening hangt een terugbetaling, dus hoort ze van iemand met een post te
  // komen. De rol `praesidium` draagt het, dus elk praesidiumlid kan indienen.
  { code: "expenses.submit", labelNl: "Rekeningen indienen", labelEn: "Submit expenses", category: "expenses" },
  // De postverantwoordelijke die de rekeningen van zijn eigen post opvolgt en
  // corrigeert. Terugbetalen, inboeken en doorsturen zitten er bewust niet in:
  // dat is geld en boekhouding, en dat is `expenses.manage`.
  { code: "expenses.managePost", labelNl: "Rekeningen van de eigen post beheren", labelEn: "Manage own post's expenses", category: "expenses" },
  // Een werkgroep die haar leden zelf terugbetaalt, vinkt dat zelf af. Enkel het
  // vinkje "terugbetaald" en enkel voor de eigen post(en); doorsturen en inboeken
  // blijven `expenses.manage`. Los van `managePost` zodat je het de
  // verantwoordelijke kan geven (LEADER-grant) zonder dat elke postbeheerder het
  // krijgt.
  { code: "expenses.reimbursePost", labelNl: "Rekeningen van de eigen post of werkgroep op terugbetaald zetten", labelEn: "Mark own post's or werkgroep's expenses as reimbursed", category: "expenses" },
  { code: "expenses.manage", labelNl: "Alle rekeningen beheren (terugbetalen, inboeken, doorsturen)", labelEn: "Manage all expenses (reimburse, book, forward)", category: "expenses" },

  // Kassa's (/admin/kassas): een post vraagt een kassa met wisselgeld aan voor
  // een activiteit, Beheer aanvaardt, maakt, geeft mee en telt na. Aanvragen zit
  // in de basisrol `praesidium`, net als een rekening indienen; beheren in de
  // rol `admin` (IT en Groep 5). Zie docs/design-decisions.md ("Kassa's").
  { code: "cashRegisters.request", labelNl: "Een kassa aanvragen", labelEn: "Request a cash register", category: "cashRegisters" },
  { code: "cashRegisters.manage", labelNl: "Kassa's beheren (aanvaarden, status zetten, tellen)", labelEn: "Manage cash registers (accept, set status, count)", category: "cashRegisters" },

  // Collect&Go (/admin/collectgo): de kastickets die de site uit het
  // Xtra-profiel van de kring haalt, en aan welke post en welk evenement ze
  // horen. Een bestelling melden vraagt geen recht: elk lid van een post,
  // werkgroep of jaarwerking kan dat voor zijn eigen groep. Dit recht is voor
  // Beheer: alle kastickets zien, ze koppelen en de verbinding met Xtra
  // beheren. Zie docs/collectgo.md.
  { code: "collectgo.manage", labelNl: "Collect&Go-kastickets beheren (alle kastickets, koppelen, verbinding met Xtra)", labelEn: "Manage Collect&Go receipts (all receipts, linking, Xtra connection)", category: "collectgo" },

  // Boekhoudcodes: de lijst waaruit een ticketverkoop en het lidmaatschap hun
  // code kiezen. Kiezen mag iedereen die een event maakt; de lijst zelf
  // aanpassen is het werk van de penning. Zie docs/ticketing.md.
  { code: "accounting.manage", labelNl: "Boekhoudcodes beheren", labelEn: "Manage accounting codes", category: "accounting" },
  // Oriëntatie online inkomsten (/admin/inkomsten): exports van Payconiq en
  // Mollie opladen en elke betaling aan een boekhoudcode koppelen. Gewoon in de
  // rol admin (IT en Groep 5), zoals de rekeningen en de kassa's.
  { code: "income.manage", labelNl: "Online inkomsten uploaden en koppelen", labelEn: "Import and match online income", category: "accounting" },

  // Bestuursorgaan (/admin/bestuursorgaan): welke budgetten en resultaten er
  // per post langs het BO passeerden, gelezen uit de gedeelde drive. Enkel voor
  // Groep 5, en bewust níét in de rol admin: IT zet de koppeling op, maar de
  // cijfers van elke post zijn het werk van het dagelijks bestuur. Zie
  // docs/design-decisions.md ("Bestuursorgaan").
  { code: "bestuursorgaan.manage", labelNl: "Budgetten en resultaten van het Bestuursorgaan opvolgen", labelEn: "Follow up budgets and results of the board meeting", category: "bestuursorgaan" },
  // De aanwezigheden op het BO (/admin/apps/aanwezigheden), uit de verslagen in
  // dezelfde BO-map. Wel in de rol admin (IT en Groep 5): wie er op een
  // vergadering zat, is geen cijfer van een post. Groep 5 ziet ze ook met
  // `bestuursorgaan.manage`.
  { code: "bestuursorgaan.attendance", labelNl: "Aanwezigheden op het Bestuursorgaan bekijken", labelEn: "View attendance at the board meeting", category: "bestuursorgaan" },

  // Adminlogboek (wie deed wat in de admin)
  { code: "audit.view", labelNl: "Adminlogboek bekijken", labelEn: "View the admin audit log", category: "it" },
  { code: "urenloopApp.manage", labelNl: "24UL-app: downloadlijst beheren", labelEn: "24UL app: manage the download list", category: "it" },
  // Een build van de VTK-app of SchussElo starten op GitHub Actions en indienen bij
  // Apple en Google (Admin › App › App releases). Zie docs/app-releases.md.
  { code: "app.release", labelNl: "App releases: builds starten en indienen bij Apple en Google", labelEn: "App releases: start builds and submit to Apple and Google", category: "it" },

] as const;

export type PermissionCode = (typeof PERMISSIONS)[number]["code"];

/**
 * Rechten die de systeemrol `admin` bewust níét krijgt, ook al "bundelt ze
 * alles". De seed en de sync bij elke start (`prisma/sync.ts`) slaan ze over.
 *
 * Admin dragen IT en Groep 5 samen. Wat enkel voor één van beide is, hoort hier
 * en krijgt een eigen rol: de budgetten en resultaten van het Bestuursorgaan
 * zijn het werk van Groep 5, en dat IT de koppeling opzette, geeft IT geen
 * reden om de cijfers van elke post te zien. Een superadmin ziet ze wel; dat is
 * de harde uitzondering op alles.
 */
export const ADMIN_EXCLUDED_PERMISSIONS: readonly PermissionCode[] = ["bestuursorgaan.manage"];
