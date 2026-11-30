import type { AppEventMoment, AppImageCrop } from "./contract";

type MomentRow = {
  start: Date;
  end: Date;
  label?: string | null;
  location?: string | null;
  imageKey?: string | null;
  imageFocusX?: number;
  imageFocusY?: number;
};

/**
 * De momenten van een reeks zoals de app ze krijgt. Enkel wat een rij of de
 * eventpagina toont; de eigen tekst van een moment zit al in de omschrijving
 * (`appDescription` in de route van één evenement).
 */
export function appMoments<M extends MomentRow>(
  moments: ReadonlyArray<M> | undefined,
  /**
   * De foto van één moment, zoals de route die voor het evenement kiest. Zonder
   * dit krijgt een moment geen foto en toont de app die van het evenement.
   */
  image?: (moment: M) => { imageUrl: string | null; imageCrop: AppImageCrop | null },
): AppEventMoment[] {
  return (moments ?? []).map((moment) => ({
    start: moment.start.toISOString(),
    end: moment.end.toISOString(),
    label: moment.label?.trim() || null,
    location: moment.location?.trim() || null,
    ...(image ? image(moment) : {}),
  }));
}
