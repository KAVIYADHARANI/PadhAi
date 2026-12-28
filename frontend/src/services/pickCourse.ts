/** Which course is a question about? Code decides, by matching words against course and topic names. */
import type { Course, Topic } from "../types";

// English and Tanglish filler that says nothing about the subject.
const FILLER = new Set(("a an and are about can do does explain for from how in is it me of on please tell the this to what when " +
  "which why with you mam sir naan inniku enna ena sollu pathi padikanum").split(" "));

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.filter((w) => w.length > 1 && !FILLER.has(w)) ?? [];

/** The course sharing the most words with the question, or null when none shares any. */
export function pickCourse(question: string, courses: Course[], topics: Record<number, Topic[]>): Course | null {
  const asked = new Set(words(question));
  let best: Course | null = null;
  let top = 0;
  for (const course of courses) {
    const known = new Set(words([course.name, ...(topics[course.id] ?? []).flatMap((t) => [t.name, t.module_name, t.learning_objective])].join(" ")));
    const score = [...asked].filter((w) => known.has(w)).length;
    if (score > top) [best, top] = [course, score];
  }
  return best;
}
