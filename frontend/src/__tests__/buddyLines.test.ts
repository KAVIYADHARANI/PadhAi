import { describe, expect, it } from "vitest";
import englishPack from "../../../backend/app/persona/english/lines.json";
import tanglishPack from "../../../backend/app/persona/tanglish/lines.json";
import { getBuddyLine, LINE_PACKS, selectBuddyLine } from "../buddy/lines";

describe("buddy lines (N3: one source, correct fallback)", () => {
  it("uses the backend persona packs as its only source", () => {
    expect(LINE_PACKS.tanglish).toEqual(tanglishPack);
    expect(LINE_PACKS.english).toEqual(englishPack);
  });

  it("returns the pack's fallback line for an unknown trigger, not an unrelated line", () => {
    expect(selectBuddyLine("no_such_trigger")?.trigger).toBe("fallback");
    expect(selectBuddyLine("no_such_trigger", undefined, "english")?.trigger).toBe("fallback");
    expect(getBuddyLine("welcome_ready", "balanced", "champ")).toContain("champ");
    expect(getBuddyLine("welcome_ready", "balanced", "champ")).not.toContain("{{");
  });

  it("prefers the tone but keeps the trigger when the tone has no line", () => {
    expect(selectBuddyLine("quiz_streak", "hype")?.id).toBe("quiz_streak_01");
    expect(selectBuddyLine("quiz_streak", "serious")?.trigger).toBe("quiz_streak");
  });

  it("keeps every line pending human review", () => {
    for (const lines of Object.values(LINE_PACKS)) {
      expect(lines.every((l) => l.reviewed_by === "pending")).toBe(true);
    }
  });
});
