import type { AppStudyShopErrorCode } from "@/lib/app-api/contract";

/** Iets met bakstenen dat niet kan. Een eigen bestand, want de winkel en het puin gebruiken ze allebei. */
export class StudyShopError extends Error {
  constructor(readonly code: AppStudyShopErrorCode) {
    super(code);
    this.name = "StudyShopError";
  }
}
