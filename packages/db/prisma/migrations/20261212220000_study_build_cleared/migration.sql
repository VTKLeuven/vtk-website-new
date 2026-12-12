-- Een werf die niet af raakte, staat sinds december 2026 als ruïne op het eiland. Wie wil,
-- laat ze ruimen voor tien bakstenen; dan staat hier wanneer. De rij zelf blijft, want de
-- tijd, de muntjes en de cijfers horen er nog bij.

-- AlterTable
ALTER TABLE "StudyBuild" ADD COLUMN "clearedAt" TIMESTAMPTZ(3);
