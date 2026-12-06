import { describe, expect, it } from "vitest";

import {
  GitHubError,
  classifyDispatchError,
  matchReleaseLog,
  workflowInputs,
  type ReleaseLogEntry,
} from "@/lib/app-releases";

describe("app-releases helpers", () => {
  it("bouwt iOS- en Android-inputs inclusief changes_not_sent_for_review en 500-tekenlimiet", () => {
    expect(
      workflowInputs({
        platform: "ios",
        version: "1.6.1",
        submit: true,
        track: "internal",
        status: "draft",
        changesNotSentForReview: true,
        notes: "genegeerd op iOS",
      }),
    ).toEqual({
      upload_to_testflight: "true",
      version_name: "1.6.1",
    });

    const longNotes = "a".repeat(600);
    const androidInputs = workflowInputs({
      platform: "android",
      version: "1.6.1",
      submit: true,
      track: "production",
      status: "draft",
      changesNotSentForReview: true,
      notes: `  ${longNotes}  `,
    });
    expect(androidInputs).toEqual({
      upload_to_play: "true",
      track: "production",
      release_status: "draft",
      changes_not_sent_for_review: "true",
      version_name: "1.6.1",
      release_notes: "a".repeat(500),
    });

    expect(
      workflowInputs({
        platform: "android",
        version: "1.6.1",
        submit: false,
        track: "internal",
        status: "completed",
        notes: "   ",
      }),
    ).toEqual({
      upload_to_play: "false",
      track: "internal",
      release_status: "completed",
      changes_not_sent_for_review: "false",
      version_name: "1.6.1",
    });
  });

  it("koppelt een run eerst op runId en valt anders terug op tijdstempel bij een 204-dispatch", () => {
    const log: ReleaseLogEntry[] = [
      {
        app: "vtk",
        platform: "android",
        runId: 12345,
        version: "1.6.1",
        submit: true,
        track: "internal",
        status: "draft",
        by: "Exact Admin",
        at: "2026-12-06T12:00:00.000Z",
      },
      {
        app: "vtk",
        platform: "android",
        runId: null,
        version: "1.6.1",
        submit: true,
        track: "internal",
        status: "draft",
        by: "Fallback Admin",
        at: "2026-12-06T13:00:00.000Z",
      },
      {
        app: "vtk",
        platform: "ios",
        runId: null,
        version: "1.6.1",
        submit: true,
        by: "iOS Admin",
        at: "2026-12-06T13:00:05.000Z",
      },
    ];

    expect(
      matchReleaseLog("vtk", { id: 12345, platform: "android", createdAt: "2026-12-06T12:00:10.000Z" }, log)?.by,
    ).toBe("Exact Admin");

    expect(
      matchReleaseLog("vtk", { id: 99999, platform: "android", createdAt: "2026-12-06T13:00:12.000Z" }, log)?.by,
    ).toBe("Fallback Admin");

    // Andere app of te ver weg in de tijd mag niet koppelen.
    expect(
      matchReleaseLog("schuss", { id: 99999, platform: "android", createdAt: "2026-12-06T13:00:12.000Z" }, log),
    ).toBeUndefined();
    expect(
      matchReleaseLog("vtk", { id: 99999, platform: "android", createdAt: "2026-12-06T13:10:00.000Z" }, log),
    ).toBeUndefined();
  });

  it("onderscheidt 401/403 en 422 van algemene GitHub-fouten", () => {
    expect(classifyDispatchError(new GitHubError("unauthorized", 401))).toBe("GITHUB_UNAUTHORIZED");
    expect(classifyDispatchError(new GitHubError("forbidden", 403))).toBe("GITHUB_UNAUTHORIZED");
    expect(classifyDispatchError(new GitHubError("invalid inputs", 422))).toBe("GITHUB_INVALID_INPUTS");
    expect(classifyDispatchError(new GitHubError("server error", 500))).toBe("GITHUB_FAILED");
    expect(classifyDispatchError(new Error("timeout"))).toBe("GITHUB_FAILED");
  });
});
