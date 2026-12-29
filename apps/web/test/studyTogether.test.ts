import { describe, expect, it } from 'vitest';
import { STUDY_WALL_STEP, studyRuinCarts, studyWallScale } from '@/lib/app-api/contract';

describe('samen op Blokken', () => {
  it('vraagt meer helpers naarmate er meer actieve mensen zijn, nooit meer dan vijf of dan er zijn', () => {
    expect([0, 1, 2, 4, 10, 25, 50, 200].map(studyRuinCarts)).toEqual([0, 1, 1, 2, 3, 4, 5, 5]);
    for (let active = 1; active < 300; active += 1) {
      expect(studyRuinCarts(active)).toBeLessThanOrEqual(active);
      expect(studyRuinCarts(active)).toBeGreaterThanOrEqual(studyRuinCarts(active - 1));
    }
  });

  it('geeft een grote groep een grotere muur, met minstens 400 pixels per actief lid tot 80 leden', () => {
    const width = (active: number) => studyWallScale(active) * STUDY_WALL_STEP.width;
    expect([0, 4, 5, 9, 25, 50, 500].map(width)).toEqual([64, 64, 96, 96, 160, 256, 256]);
    for (let active = 1; active <= 80; active += 1)
      expect((width(active) * studyWallScale(active) * STUDY_WALL_STEP.height) / active).toBeGreaterThan(400);
  });
});
