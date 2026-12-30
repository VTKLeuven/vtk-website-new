-- Sinds 30 december 2026 koop je elke stijl van een avatar in Blokken apart
-- (`avatar:panda.bamboe`, `STUDY_AVATAR_VARIANT_PRICE`). Voordien hoorden ze bij de
-- gewone. Wie er op dit moment een draagt, houdt die: ze komt gratis bij zijn
-- aankopen, anders was ze weg zodra hij even iets anders aandoet.
INSERT INTO "StudyItem" ("id", "userId", "item", "price")
SELECT gen_random_uuid()::text, "userId", 'avatar:' || "avatar", 0
FROM "StudyProfile"
WHERE "avatar" IN (
  'panda.bamboe', 'panda.gluurt',
  'eend.zonnebril', 'eend.piraat', 'eend.cowboy',
  'woerd.heer', 'woerd.piloot', 'woerd.koning',
  'eendvrouw.heer', 'eendvrouw.piloot', 'eendvrouw.koning'
)
ON CONFLICT ("userId", "item") DO NOTHING;
