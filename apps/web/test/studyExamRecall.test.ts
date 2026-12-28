import { describe, expect, it } from "vitest";
import { looksLikeExamQuestion } from "@/lib/app-api/contract";
import { storableText } from "@/lib/app-api/storableText";
import { pushAt } from "@/lib/app-api/studyExamRecall";

describe("looksLikeExamQuestion", () => {
  it.each([
    "Taylorreeks", "Wet v. Ohm", "ODE 2", "$E=mc^2$", "SVD", "t-test", "∇×E", "Precision en recall", "Memory test",
    "Bewijs dat 𝑓 continu is", "NO en NO2", "Wat is entropie?", "Leg de wet van Ohm uit", "Over alles van thermodynamica",
  ])("laat %s door", (text) => expect(looksLikeExamQuestion(text)).toBe(true));

  it.each([
    "ik weet niets meer", "Ik weet het echt niet meer...", "geen idee meer", "Geen idee over deze vraag", "weet 't niet", "niks",
    "asdf qwerty", "blabla stuff", "azerty", "xxxx", "hahaha", "test", "test 3", "sorry, alles vergeten!",
    "I don't know", "I don’t remember anything", "no idea", "I forgot everything about this exam", "nothing", "idk", "can't recall",
    "", "??", "a", "123456", "🎉🎉🎉", "...",
  ])("weigert %s", (text) => expect(looksLikeExamQuestion(text)).toBe(false));
});

describe("storableText", () => {
  it("haalt stuurtekens en halve emoji weg, en laat de rest staan", () => {
    expect(storableText("Wat\u0000 is\u0007 dit?")).toBe("Wat is dit?");
    expect(storableText("half \ud83c einde \udf89")).toBe("half  einde ");
    expect(storableText("heel \u{1F389}, \u{1D453}(x)\r\nen\tverder")).toBe("heel \u{1F389}, \u{1D453}(x)\nen\tverder");
  });
});

describe("pushAt", () => {
  const at = (date: string, time: string | null, duration: number | null) => pushAt({ date, time, duration }).toISOString();
  it("stuurt een uur na het einde, maar niet tussen 23:00 en 8:00", () => {
    expect(at("2027-01-11", "09:00", null)).toBe("2027-01-11T12:00:00.000Z"); // 13:00
    expect(at("2027-01-11", "18:00", 239)).toBe("2027-01-11T21:59:00.000Z"); // 22:59
    expect(at("2027-01-11", "18:00", 240)).toBe("2027-01-12T07:00:00.000Z"); // 23:00 wordt 8:00
    expect(at("2027-01-11", "21:00", 180)).toBe("2027-01-12T07:00:00.000Z"); // 1:00 's nachts
    expect(at("2027-01-11", null, null)).toBe("2027-01-11T18:00:00.000Z"); // zonder uur: 19:00
    // De nacht van het zomeruur: 8:00 is dan 6:00 UTC.
    expect(at("2027-03-27", "21:00", 180)).toBe("2027-03-28T06:00:00.000Z");
  });
});
