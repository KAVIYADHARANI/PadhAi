import { ChatActionResult, CourseTab } from "../types";

/** Course tab that each chat agent's results live in (mirrors backend TAB_FOR_AGENT). */
const TAB_FOR_AGENT: Record<string, CourseTab> = {
  quiz_gen: "quiz",
  flashcards: "flashcards",
  roadmap: "roadmap",
  insights: "progress",
  tutor: "chat",
};

export function tabForAgent(agent?: string | null): CourseTab | null {
  if (!agent) return null;
  return TAB_FOR_AGENT[agent] ?? null;
}

const TAB_LABEL: Record<CourseTab, string> = {
  materials: "Knowledge Base",
  roadmap: "Study Roadmap",
  chat: "Chat",
  quiz: "Practice Quiz",
  flashcards: "Flashcards",
  progress: "Mastery & Progress",
};

export function actionResultLinkLabel(result: ChatActionResult): string {
  return `Open ${TAB_LABEL[result.tab] ?? result.tab}`;
}

export type ChatNavigate = (tab: CourseTab, opts?: { topicId?: number | null }) => void;
