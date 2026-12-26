import { describe, expect, it } from "vitest";
import { groupCourses, searchCourses } from "@/lib/discord/courseSearch";

const option = (id: string, label: string, category: string) => ({ id, label, category, full: false });
const all = [
  option("1", "analyse deel 1", "👷 POC Ba I (Sem 1)"),
  option("2", "po 1a", "👷 POC Ba I (Sem 1)"),
  option("3", "artificiële intelligentie", "💻 POC Computerwetenschappen"),
  option("4", "besturingssystemen", "💻 POC Computerwetenschappen"),
];
const ids = (query: string) => searchCourses(all, query).map((course) => course.id);

describe("vakken zoeken", () => {
  it("zoekt zonder accenten, hoofdletters, streepjes of vaste volgorde", () => {
    expect(ids("ARTIFICIELE")).toEqual(["3"]);
    expect(ids("PO-1A")).toEqual(["2"]);
    expect(ids("1 analyse")).toEqual(["1"]);
    expect(ids("  ")).toHaveLength(4);
    expect(ids("bestaat niet")).toEqual([]);
  });
  it("toont een hele richting als geen vak zo heet", () => {
    expect(ids("computerwet")).toEqual(["3", "4"]);
  });
  it("groepeert in de volgorde van Discord", () => {
    expect(groupCourses(all).map(([category, courses]) => [category, courses.length])).toEqual([["👷 POC Ba I (Sem 1)", 2], ["💻 POC Computerwetenschappen", 2]]);
  });
});
