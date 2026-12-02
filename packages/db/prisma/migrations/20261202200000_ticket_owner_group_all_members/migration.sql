-- Een ticketevent is van de hele post, niet enkel van de verantwoordelijke.
-- Tot nu kreeg de eigenaarspost bij het aanmaken een MANAGER-grant met scope
-- LEADS_ONLY; nieuwe events krijgen ALL_MEMBERS. Bestaande events gaan mee (zo
-- gevraagd): de standaardgrant van de eigenaarspost wordt ALL_MEMBERS, en een
-- event waarop de eigenaarspost geen grant meer had, krijgt er een.
--
-- Enkel de grant van de eigenaarspost zelf met rol MANAGER: een grant voor een
-- andere post, of met een andere rol, is met de hand gezet en blijft staan.

UPDATE "TicketEventGroupGrant" g
SET "scope" = 'ALL_MEMBERS'
FROM "TicketEvent" e
WHERE g."eventId" = e."id"
  AND g."groupId" = e."ownerGroupId"
  AND g."role" = 'MANAGER'
  AND g."scope" = 'LEADS_ONLY';

INSERT INTO "TicketEventGroupGrant" ("id", "eventId", "groupId", "role", "scope", "createdAt")
SELECT gen_random_uuid()::text, e."id", e."ownerGroupId", 'MANAGER', 'ALL_MEMBERS', CURRENT_TIMESTAMP
FROM "TicketEvent" e
WHERE NOT EXISTS (
  SELECT 1 FROM "TicketEventGroupGrant" g
  WHERE g."eventId" = e."id" AND g."groupId" = e."ownerGroupId"
);
