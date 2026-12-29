-- Materiaal van het Theokot op logistiek.vtk.be: een tweede eigenaar naast
-- Logistiek, met een eigen inventaris, eigen aanvragen en een eigen recht.
--
-- Wat bestaande rijen krijgen: "owner" = LOGISTIEK, op elke categorie, elk item
-- en elke aanvraag. Dat klopt voor allemaal: tot nu was alles van de loods, van
-- het depot of van Flesserke, en daar beslist Logistiek over. Geen backfill.

-- CreateEnum
CREATE TYPE "UitleenOwner" AS ENUM ('LOGISTIEK', 'THEOKOT');

-- AlterEnum
ALTER TYPE "UitleenNotifyKind" ADD VALUE 'theokot';

-- AlterTable
ALTER TABLE "UitleenCategory" ADD COLUMN     "owner" "UitleenOwner" NOT NULL DEFAULT 'LOGISTIEK';

-- AlterTable
ALTER TABLE "UitleenItem" ADD COLUMN     "owner" "UitleenOwner" NOT NULL DEFAULT 'LOGISTIEK';

-- AlterTable
ALTER TABLE "UitleenReservation" ADD COLUMN     "owner" "UitleenOwner" NOT NULL DEFAULT 'LOGISTIEK';

-- CreateIndex
CREATE INDEX "UitleenItem_owner_active_idx" ON "UitleenItem"("owner", "active");

-- CreateIndex
CREATE INDEX "UitleenReservation_owner_status_idx" ON "UitleenReservation"("owner", "status");


-- Het recht en de rol. De Permission-rij staat hier zelf, want de config-sync
-- draait pas na `migrate deploy`.
INSERT INTO "Permission" ("id", "code", "labelNl", "labelEn", "category")
VALUES (
  'permission-logistiek-theokot',
  'logistiek.theokot',
  'Materiaal van het Theokot uitlenen (inventaris en aanvragen)',
  'Lend out Theokot equipment (inventory and requests)',
  'logistiek'
)
ON CONFLICT ("code") DO UPDATE
SET
  "labelNl" = EXCLUDED."labelNl",
  "labelEn" = EXCLUDED."labelEn",
  "category" = EXCLUDED."category";

INSERT INTO "Role" ("id", "code", "nameNl", "nameEn", "descriptionNl", "descriptionEn", "order", "system", "createdAt", "updatedAt")
VALUES (
  'role-theokot-materiaal',
  'theokot-materiaal',
  'Theokot-materiaal',
  'Theokot equipment',
  'Het materiaal van het Theokot uitlenen op logistiek.vtk.be: inventaris en aanvragen.',
  'Lend out Theokot equipment on logistiek.vtk.be: inventory and requests.',
  11,
  false,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" AS role
CROSS JOIN "Permission" AS permission
WHERE role."code" IN ('theokot-materiaal', 'admin') AND permission."code" = 'logistiek.theokot'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Aan de groco van Theokot (LEADER), niet aan de hele post. Wie er buiten de
-- groco nog bij moet, krijgt de rol persoonlijk in /admin.
INSERT INTO "GroupRole" ("groupId", "roleId", "kind")
SELECT grp."id", role."id", 'LEADER'
FROM "Group" AS grp
CROSS JOIN "Role" AS role
WHERE grp."code" = 'THEOKOT' AND role."code" = 'theokot-materiaal'
ON CONFLICT ("groupId", "roleId", "kind") DO NOTHING;


-- De inventaris 26-27 van het Theokot ("Materiaal 26-27 - Overige"). Vaste id's,
-- zodat dezelfde rij in elke database dezelfde is. Wat er per doos stond, telt
-- als één; "veel" (pizzadozen, rietjes) staat op 100 met een zin erbij.
INSERT INTO "UitleenCategory" ("id", "owner", "name", "sortIndex", "updatedAt")
VALUES
  ('theokot-cat-glazen', 'THEOKOT', 'Glazen', 0, CURRENT_TIMESTAMP),
  ('theokot-cat-tv', 'THEOKOT', 'Tv en consoles', 1, CURRENT_TIMESTAMP),
  ('theokot-cat-pooltafel', 'THEOKOT', 'Pooltafel', 2, CURRENT_TIMESTAMP),
  ('theokot-cat-meubels', 'THEOKOT', 'Meubels', 3, CURRENT_TIMESTAMP),
  ('theokot-cat-gezelschapsspellen', 'THEOKOT', 'Gezelschapsspellen', 4, CURRENT_TIMESTAMP),
  ('theokot-cat-stockot', 'THEOKOT', 'Stockot', 5, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "UitleenItem" ("id", "owner", "categoryId", "name", "description", "quantity", "updatedAt")
VALUES
  ('theokot-bierglazen', 'THEOKOT', 'theokot-cat-glazen', 'Bierglazen', NULL, 36, CURRENT_TIMESTAMP),
  ('theokot-cavaglazen', 'THEOKOT', 'theokot-cat-glazen', 'Cavaglazen', NULL, 368, CURRENT_TIMESTAMP),
  ('theokot-wijnglazen', 'THEOKOT', 'theokot-cat-glazen', 'Wijnglazen', NULL, 85, CURRENT_TIMESTAMP),
  ('theokot-longdrinkglazen', 'THEOKOT', 'theokot-cat-glazen', 'Longdrinkglazen', NULL, 224, CURRENT_TIMESTAMP),
  ('theokot-switch', 'THEOKOT', 'theokot-cat-tv', 'Nintendo Switch', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-switch-controllers', 'THEOKOT', 'theokot-cat-tv', 'Switch-controllers (bakjes)', NULL, 4, CURRENT_TIMESTAMP),
  ('theokot-controllers', 'THEOKOT', 'theokot-cat-tv', 'Controllers (bakjes)', NULL, 9, CURRENT_TIMESTAMP),
  ('theokot-consoles', 'THEOKOT', 'theokot-cat-tv', 'Consoles', NULL, 3, CURRENT_TIMESTAMP),
  ('theokot-pro-controller', 'THEOKOT', 'theokot-cat-tv', 'Pro controller', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-poolballen', 'THEOKOT', 'theokot-cat-pooltafel', 'Poolballen', NULL, 16, CURRENT_TIMESTAMP),
  ('theokot-poolballen-reserve', 'THEOKOT', 'theokot-cat-pooltafel', 'Poolballen (reserve)', NULL, 16, CURRENT_TIMESTAMP),
  ('theokot-keu-groot', 'THEOKOT', 'theokot-cat-pooltafel', 'Keu, groot', NULL, 5, CURRENT_TIMESTAMP),
  ('theokot-keu-klein', 'THEOKOT', 'theokot-cat-pooltafel', 'Keu, klein', NULL, 2, CURRENT_TIMESTAMP),
  ('theokot-tafels', 'THEOKOT', 'theokot-cat-meubels', 'Tafels', NULL, 11, CURRENT_TIMESTAMP),
  ('theokot-tafels-oud', 'THEOKOT', 'theokot-cat-meubels', 'Tafels (oud)', NULL, 6, CURRENT_TIMESTAMP),
  ('theokot-stoelen', 'THEOKOT', 'theokot-cat-meubels', 'Stoelen', NULL, 52, CURRENT_TIMESTAMP),
  ('theokot-toogstoelen', 'THEOKOT', 'theokot-cat-meubels', 'Toogstoelen', NULL, 6, CURRENT_TIMESTAMP),
  ('theokot-zetels', 'THEOKOT', 'theokot-cat-meubels', 'Zetels', NULL, 7, CURRENT_TIMESTAMP),
  ('theokot-speelkaarten', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Pakken speelkaarten', NULL, 20, CURRENT_TIMESTAMP),
  ('theokot-yali', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Yali', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-mens-erger-je-niet', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Mens erger je niet', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-azul', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Azul', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-twister', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Twister', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-rummikub', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Rummikub', NULL, 2, CURRENT_TIMESTAMP),
  ('theokot-jenga', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Jenga', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-clever', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Clever', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-regenwormen', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Regenwormen', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-uno', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Uno', NULL, 3, CURRENT_TIMESTAMP),
  ('theokot-bingo', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Bingo', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-schuivers', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Schuivers', NULL, 3, CURRENT_TIMESTAMP),
  ('theokot-vier-op-een-rij', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Vier op een rij', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-black-stories', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Black Stories', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-bejeweled', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Bejeweled', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-jeu-dechecs', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Jeu d''échecs', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-codenames', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Codenames', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-catan', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Catan', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-7-wonders', 'THEOKOT', 'theokot-cat-gezelschapsspellen', '7 Wonders', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-schaakbord', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Schaakbord', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-dora-lotto', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Dora-lotto', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-saboteur', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Saboteur', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-cards-against-humanity', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Cards Against Humanity', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-verboden-eiland', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Het Verboden Eiland', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-reis-door-europa', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Reis door Europa', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-ticket-to-ride', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Ticket to Ride', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-paleo', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Paleo', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-texas-holdem', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Texas Hold''em', NULL, 2, CURRENT_TIMESTAMP),
  ('theokot-pandemic', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Pandemic', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-stratego', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Stratego', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-weerwolven', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Weerwolven', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-pokerset', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Pokerset', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-risk', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Risk', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-pocket-pictionary', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Pocket Pictionary', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-beverbende', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Beverbende', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-boonanza', 'THEOKOT', 'theokot-cat-gezelschapsspellen', 'Boonanza', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-pizzadozen', 'THEOKOT', 'theokot-cat-stockot', 'Pizzadozen', 'Niet precies geteld: er zijn er veel.', 100, CURRENT_TIMESTAMP),
  ('theokot-pizzaovens', 'THEOKOT', 'theokot-cat-stockot', 'Pizzaovens', NULL, 5, CURRENT_TIMESTAMP),
  ('theokot-latex-handschoenen', 'THEOKOT', 'theokot-cat-stockot', 'Latex handschoenen', NULL, 16, CURRENT_TIMESTAMP),
  ('theokot-projectorsteun', 'THEOKOT', 'theokot-cat-stockot', 'Projectorsteun', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-versiering-oktoberfest', 'THEOKOT', 'theokot-cat-stockot', 'Versiering Oktoberfest', 'Eén doos.', 1, CURRENT_TIMESTAMP),
  ('theokot-gourmetplaten', 'THEOKOT', 'theokot-cat-stockot', 'Gourmetplaten', NULL, 3, CURRENT_TIMESTAMP),
  ('theokot-kerstboom', 'THEOKOT', 'theokot-cat-stockot', 'Kerstboom', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-lampen', 'THEOKOT', 'theokot-cat-stockot', 'Lampen', 'Eén doos.', 1, CURRENT_TIMESTAMP),
  ('theokot-sprayverf', 'THEOKOT', 'theokot-cat-stockot', 'Sprayverf', 'Eén doos.', 1, CURRENT_TIMESTAMP),
  ('theokot-karaokeset', 'THEOKOT', 'theokot-cat-stockot', 'Karaokeset', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-kerstversiering', 'THEOKOT', 'theokot-cat-stockot', 'Kerstversiering', 'Eén doos.', 1, CURRENT_TIMESTAMP),
  ('theokot-pingpongballen', 'THEOKOT', 'theokot-cat-stockot', 'Pingpongballen', NULL, 100, CURRENT_TIMESTAMP),
  ('theokot-rietjes', 'THEOKOT', 'theokot-cat-stockot', 'Rietjes', 'Niet precies geteld: er zijn er veel.', 100, CURRENT_TIMESTAMP),
  ('theokot-kraanset', 'THEOKOT', 'theokot-cat-stockot', 'Kraanset', NULL, 1, CURRENT_TIMESTAMP),
  ('theokot-dekentjes', 'THEOKOT', 'theokot-cat-stockot', 'Dekentjes', NULL, 4, CURRENT_TIMESTAMP),
  ('theokot-theekokers', 'THEOKOT', 'theokot-cat-stockot', 'Theekokers', NULL, 2, CURRENT_TIMESTAMP),
  ('theokot-cocktailsets', 'THEOKOT', 'theokot-cat-stockot', 'Cocktailsets', NULL, 2, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
