/**
 * Buddy dialogue lines.
 *
 * Single source: the backend persona packs (backend/app/persona/<pack>/lines.json),
 * imported at build time; the API endpoint GET /api/buddy/line reads the same files.
 * Every line carries reviewed_by; lines stay "pending" until a human reviews them.
 */

import englishLines from "@persona/english/lines.json";
import tanglishLines from "@persona/tanglish/lines.json";

export interface BuddyLine {
  id: string;
  trigger: string;
  tone: string;
  text: string;
  reviewed_by: string;
  reviewed_on: string;
}

export type PersonaPackName = "tanglish" | "english";

export const LINE_PACKS: Record<PersonaPackName, BuddyLine[]> = {
  tanglish: tanglishLines as BuddyLine[],
  english: englishLines as BuddyLine[],
};

/** Back-compat export: the default (Tanglish) pack. */
export const APPROVED_LINES: BuddyLine[] = LINE_PACKS.tanglish;

export const FALLBACK_TRIGGER = "fallback";

/** Same rule as backend select_line: trigger (preferring tone), else the pack's fallback line. */
export function selectBuddyLine(
  trigger: string,
  tone?: string,
  pack: PersonaPackName = "tanglish"
): BuddyLine | null {
  const lines = LINE_PACKS[pack] ?? LINE_PACKS.tanglish;
  let matching = lines.filter((l) => l.trigger === trigger);
  if (matching.length === 0) matching = lines.filter((l) => l.trigger === FALLBACK_TRIGGER);
  if (tone) {
    const withTone = matching.filter((l) => l.tone === tone);
    if (withTone.length > 0) matching = withTone;
  }
  return matching[0] ?? null;
}

/** Returns a line's text with {{address_term}} substituted ("" if the pack has no lines). */
export function getBuddyLine(
  trigger: string,
  tone?: string,
  addressTerm: string = "boss",
  pack: PersonaPackName = "tanglish"
): string {
  const selected = selectBuddyLine(trigger, tone, pack);
  return selected ? selected.text.replace(/\{\{address_term\}\}/g, addressTerm) : "";
}
