import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@vtk/db", () => ({ prisma: {} }));

import { cleanChannelChoice, courseChannelsSchema, crowdedChannels, isFull, newlyChosenFull } from "@/lib/discord/courseChannels";

const channel = (id: string, used: number) => ({ id, name: `vak-${id}`, category: "POC", used });
const all = [channel("a", 799), channel("b", 800), channel("c", 949), channel("d", 950)];

describe("vakkanalen die vol raken", () => {
  it("waarschuwt vanaf 80%, het volste eerst", () => {
    expect(crowdedChannels(all).map((c) => c.id)).toEqual(["d", "c", "b"]);
  });
  it("sluit een vak voor nieuwe leden voor Discord weigert, maar laat wie erin zit erin", () => {
    expect(all.filter(isFull).map((c) => c.id)).toEqual(["d"]);
    expect(newlyChosenFull(["a", "d"], [], all).map((c) => c.id)).toEqual(["d"]);
    expect(newlyChosenFull(["a", "d"], ["d"], all)).toEqual([]);
  });
  it("houdt enkel gekende kanalen over en leest een lijst zonder tellingen", () => {
    expect(cleanChannelChoice(["a", "x", "a"], all)).toEqual(["a"]);
    expect(courseChannelsSchema.parse([{ id: "123456789012345678", name: "x", category: "y" }])[0].used).toBe(0);
  });
});
