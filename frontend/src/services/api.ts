import {
  AttemptResult,
  AttemptSubmission,
  ChatHistoryResponse,
  ChatStreamCallbacks,
  ChatStreamRequest,
  Course,
  CourseProgress,
  CreateCourseInput,
  Document,
  Flashcard,
  FlashcardListResponse,
  FlashcardReviewResult,
  Lesson,
  LessonChatResponse,
  LessonNote,
  LessonProgress,
  LessonProgressUpdateRequest,
  QuizResponse,
  RoadmapItem,
  RoadmapProgress,
  Topic,
  User,
  SourceReference,
} from "../types";
import { getAuthToken } from "./firebase";

const API_BASE_URL =
  typeof import.meta.env.VITE_API_BASE_URL === "string"
    ? import.meta.env.VITE_API_BASE_URL
    : "";

export const MAX_UPLOAD_MB = 25;
// Only PDFs are processed by the backend ingestion pipeline (see backend/app/api/courses.py).
export const ALLOWED_EXTENSIONS = [".pdf"];
export const ALLOWED_MIME_TYPES = ["application/pdf"];
export const IMAGE_UPLOAD_MESSAGE =
  "Image uploads (PNG, JPG, JPEG, TIFF) are not supported yet. Please upload a PDF; you can save or scan images to PDF first.";

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

/** The backend's error detail as text; validation errors arrive as a list of {loc, msg}. */
function detailText(detail: unknown): string | null {
  if (typeof detail === "string") return detail || null;
  if (!Array.isArray(detail)) return null;
  return detail.map((d) => `${d.loc?.slice(-1)[0] ?? "input"}: ${d.msg}`).join("; ") || null;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  const token = await getAuthToken(isRetry);
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  // Set json content-type unless body is FormData (file upload)
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const url = `${API_BASE_URL}${path}`;
  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorDetail = `Request failed with status ${response.status}`;
    try {
      const errJson = await response.json();
      errorDetail = detailText(errJson?.detail) ?? errorDetail;
    } catch {
      // Body not json
    }

    // If 401 Unauthorized occurs on an authenticated request and we haven't retried yet,
    // refresh the Firebase ID token and retry once without looping.
    if (response.status === 401 && !isRetry && token) {
      const freshToken = await getAuthToken(true);
      if (freshToken) {
        return request<T>(path, options, true);
      }
    }

    throw new ApiError(response.status, errorDetail);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

/** The sources in a saved reply's list: "- [doc p.3] `notes.pdf` — Page 3" (output_guard.py). */
function readSources(reply: string): SourceReference[] {
  return [...reply.matchAll(/^- \[doc p\.(\d+)\] `(.+)` — Page \d+$/gm)].map(([, page, name]) => ({
    document_name: name,
    page: Number(page),
  }));
}

export const api = {
  // Current user info
  async getMe(): Promise<User> {
    return request<User>("/api/me");
  },

  async deleteAccount(): Promise<void> {
    await request<void>("/api/me", {
      method: "DELETE",
    });
  },

  // Courses
  async getCourses(): Promise<Course[]> {
    return request<Course[]>("/api/courses");
  },

  async createCourse(input: CreateCourseInput): Promise<Course> {
    return request<Course>("/api/courses", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async deleteCourse(courseId: number): Promise<void> {
    await request<void>(`/api/courses/${courseId}`, {
      method: "DELETE",
    });
  },

  // Documents
  async getCourseDocuments(courseId: number): Promise<Document[]> {
    return request<Document[]>(`/api/courses/${courseId}/documents`);
  },

  async uploadDocument(courseId: number, file: File): Promise<Document> {
    const formData = new FormData();
    formData.append("file", file);

    return request<Document>(`/api/courses/${courseId}/documents`, {
      method: "POST",
      body: formData,
    });
  },

  async reprocessDocument(courseId: number, documentId: number): Promise<Document> {
    return request<Document>(`/api/courses/${courseId}/documents/${documentId}/reprocess`, {
      method: "POST",
    });
  },

  async getDocument(documentId: number): Promise<Document> {
    return request<Document>(`/api/documents/${documentId}`);
  },

  // Topics
  async getCourseTopics(courseId: number): Promise<Topic[]> {
    return request<Topic[]>(`/api/courses/${courseId}/topics`);
  },

  async reprocessCourseTopics(courseId: number): Promise<Topic[]> {
    return request<Topic[]>(`/api/courses/${courseId}/reprocess-topics`, {
      method: "POST",
    });
  },

  // Quizzes & Attempts
  /** topicId null: one question from every topic. */
  async generateQuiz(courseId: number, topicId: number | null, count = 5): Promise<QuizResponse> {
    return request<QuizResponse>("/api/quizzes", {
      method: "POST",
      body: JSON.stringify({
        course_id: courseId,
        topic_id: topicId,
        count,
      }),
    });
  },

  async submitAttempt(submission: AttemptSubmission): Promise<AttemptResult> {
    return request<AttemptResult>("/api/attempts", {
      method: "POST",
      body: JSON.stringify(submission),
    });
  },

  // Progress
  async getCourseProgress(courseId: number): Promise<CourseProgress> {
    return request<CourseProgress>(`/api/progress/${courseId}`);
  },

  // Roadmap
  async getCourseRoadmap(courseId: number): Promise<RoadmapProgress> {
    return request<RoadmapProgress>(`/api/courses/${courseId}/roadmap`);
  },

  async generateCourseRoadmap(courseId: number, overwrite = false): Promise<RoadmapProgress> {
    const query = overwrite ? "?overwrite=true" : "";
    return request<RoadmapProgress>(`/api/courses/${courseId}/roadmap${query}`, {
      method: "POST",
    });
  },

  async replanCourseRoadmap(courseId: number): Promise<RoadmapProgress> {
    return request<RoadmapProgress>(`/api/courses/${courseId}/roadmap/replan`, {
      method: "POST",
    });
  },

  async updateRoadmapItem(
    courseId: number,
    itemId: number,
    payload: { completed?: boolean; task_id?: string; task_completed?: boolean }
  ): Promise<RoadmapItem> {
    return request<RoadmapItem>(`/api/courses/${courseId}/roadmap/${itemId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  // Chat / Assistant
  async getChatHistory(courseId: number): Promise<ChatHistoryResponse> {
    const history = await request<ChatHistoryResponse>(`/api/courses/${courseId}/chat/history`);
    // The server saves the source list as text only: read the PDF names back from it.
    const messages = history.messages.map((msg) =>
      msg.role === "assistant" ? { ...msg, sources: readSources(msg.content) } : msg
    );
    return { ...history, messages };
  },

  async streamChatMessage(
    courseId: number,
    payload: ChatStreamRequest,
    callbacks: ChatStreamCallbacks
  ): Promise<void> {
    const token = await getAuthToken();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}/api/courses/${courseId}/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...payload,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      let errorData;
      try {
        errorData = JSON.parse(errText);
      } catch {
        errorData = errText;
      }
      const detail = typeof errorData?.detail === "string" ? errorData.detail : null;
      const err = new ApiError(
        response.status,
        detail ?? `HTTP error ${response.status}`,
        errorData
      );
      callbacks.onError?.(err);
      throw err;
    }

    if (!response.body) {
      callbacks.onDone?.();
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    // Outside the loop: a network chunk can end between an "event:" line and its "data:" line.
    let currentEvent = "message";

    let doneCalled = false;
    const emitDoneOnce = () => {
      if (!doneCalled) {
        doneCalled = true;
        callbacks.onDone?.();
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            currentEvent = "message";
            continue;
          }
          if (trimmed.startsWith("event:")) {
            currentEvent = trimmed.slice("event:".length).trim();
          } else if (trimmed.startsWith("data:")) {
            const rawData = trimmed.slice("data:".length).trim();
            try {
              const data = JSON.parse(rawData);
              switch (currentEvent) {
                case "agent":
                  callbacks.onAgent?.(data.agent);
                  break;
                case "route_source":
                  callbacks.onRouteSource?.(data.source ?? data.route_source);
                  break;
                case "chip":
                  callbacks.onChip?.(data);
                  break;
                case "action_result":
                  callbacks.onActionResult?.(data);
                  break;
                case "token":
                  callbacks.onToken?.(data.token);
                  break;
                case "replace":
                  callbacks.onReplace?.(data.reply ?? data.text);
                  break;
                case "citations":
                  callbacks.onCitations?.(data.citations || [], data.sources);
                  break;
                case "done":
                  emitDoneOnce();
                  break;
              }
            } catch {
              // Ignore invalid JSON on data line
            }
          }
        }
      }
      emitDoneOnce();
    } catch (err: any) {
      callbacks.onError?.(err);
      throw err;
    }
  },

  async clearChatHistory(courseId: number): Promise<void> {
    await request<void>(`/api/courses/${courseId}/chat/history`, {
      method: "DELETE",
    });
  },

  // Buddy & Sessions
  async getBuddySettings(): Promise<BuddySettingsResponse> {
    return request<BuddySettingsResponse>("/api/buddy/settings");
  },

  async updateBuddySettings(
    payload: BuddySettingsUpdateRequest
  ): Promise<BuddySettingsResponse> {
    return request<BuddySettingsResponse>("/api/buddy/settings", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async startStudySession(courseId: number): Promise<StudySessionResponse> {
    return request<StudySessionResponse>("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ course_id: courseId }),
    });
  },

  async updateStudySession(
    sessionId: number,
    payload: StudySessionUpdateRequest,
    opts: { keepalive?: boolean } = {}
  ): Promise<StudySessionResponse> {
    return request<StudySessionResponse>(`/api/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
      // keepalive lets the final update survive the page closing
      keepalive: opts.keepalive,
    });
  },

  async recordBreakEvent(
    sessionId: number,
    payload: BreakEventCreateRequest
  ): Promise<BreakEventResponse> {
    return request<BreakEventResponse>(`/api/sessions/${sessionId}/breaks`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // Interactive Lessons & Learning Companion
  async getLesson(
    courseId: number,
    itemId: number,
    taskId: string
  ): Promise<Lesson> {
    return request<Lesson>(
      `/api/courses/${courseId}/roadmap/${itemId}/tasks/${taskId}/lesson`
    );
  },

  async generateLesson(
    courseId: number,
    itemId: number,
    taskId: string,
    overwrite = false
  ): Promise<Lesson> {
    const query = overwrite ? "?overwrite=true" : "";
    return request<Lesson>(
      `/api/courses/${courseId}/roadmap/${itemId}/tasks/${taskId}/lesson${query}`,
      { method: "POST" }
    );
  },

  async getLessonProgress(
    courseId: number,
    itemId: number,
    taskId: string
  ): Promise<LessonProgress> {
    return request<LessonProgress>(
      `/api/courses/${courseId}/roadmap/${itemId}/tasks/${taskId}/lesson/progress`
    );
  },

  async updateLessonProgress(
    courseId: number,
    itemId: number,
    taskId: string,
    payload: LessonProgressUpdateRequest
  ): Promise<LessonProgress> {
    return request<LessonProgress>(
      `/api/courses/${courseId}/roadmap/${itemId}/tasks/${taskId}/lesson/progress`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    );
  },

  async getLessonNotes(courseId: number): Promise<LessonNote[]> {
    return request<LessonNote[]>(`/api/courses/${courseId}/notes`);
  },

  async saveLessonNote(courseId: number, lessonId: number, body: string): Promise<LessonNote> {
    return request<LessonNote>(`/api/courses/${courseId}/notes`, {
      method: "PUT",
      body: JSON.stringify({ lesson_id: lessonId, body }),
    });
  },

  async deleteLessonNote(courseId: number, noteId: number): Promise<void> {
    await request<void>(`/api/courses/${courseId}/notes/${noteId}`, { method: "DELETE" });
  },

  async sendLessonChatMessage(
    courseId: number,
    itemId: number,
    taskId: string,
    payload: {
      message: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      current_section_title?: string;
      current_exercise_id?: string;
      user_tone_setting?: "full" | "balanced" | "serious" | "english_only";
    }
  ): Promise<LessonChatResponse> {
    return request<LessonChatResponse>(
      `/api/courses/${courseId}/roadmap/${itemId}/tasks/${taskId}/lesson/chat`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  // Flashcards (Spaced Repetition SM-2)
  async generateFlashcards(
    courseId: number,
    topicId?: number | null,
    count: number = 5
  ): Promise<Flashcard[]> {
    return request<Flashcard[]>("/api/flashcards/generate", {
      method: "POST",
      body: JSON.stringify({
        course_id: courseId,
        topic_id: topicId ?? null,
        count,
      }),
    });
  },

  async getDueFlashcards(courseId: number): Promise<Flashcard[]> {
    return request<Flashcard[]>(`/api/flashcards/due?course_id=${courseId}`);
  },

  async getCourseFlashcards(
    courseId: number,
    topicId?: number | null
  ): Promise<FlashcardListResponse> {
    const url = topicId != null
      ? `/api/flashcards?course_id=${courseId}&topic_id=${topicId}`
      : `/api/flashcards?course_id=${courseId}`;
    return request<FlashcardListResponse>(url);
  },

  async reviewFlashcard(
    cardId: number,
    quality: number
  ): Promise<FlashcardReviewResult> {
    return request<FlashcardReviewResult>(`/api/flashcards/${cardId}/review`, {
      method: "POST",
      body: JSON.stringify({ quality }),
    });
  },

  async deleteFlashcard(cardId: number): Promise<void> {
    await request<void>(`/api/flashcards/${cardId}`, {
      method: "DELETE",
    });
  },

  // Dashboard summary across all courses (measured data only)
  async getDashboardSummary(timeZone: string | undefined = browserTimeZone()): Promise<DashboardSummary> {
    // Days and streaks are counted in the student's own timezone.
    const query = timeZone ? `?tz=${encodeURIComponent(timeZone)}` : "";
    return request<DashboardSummary>(`/api/dashboard${query}`);
  },

  // Weekly Recap
  async getWeeklyRecap(courseId: number): Promise<WeeklyRecapResponse> {
    return request<WeeklyRecapResponse>(`/api/courses/${courseId}/recap`);
  },
};

export interface WeeklyRecapResponse {
  headline: string;
  summary: string;
  focus_highlight: string;
  next_week_goal: string;
  is_fallback: boolean;
  /** False when nothing was recorded in the 7-day window. */
  has_activity?: boolean;
  stats?: WeeklyRecapStats | null;
}

/** The browser's IANA timezone (e.g. "Asia/Kolkata"), or undefined if unavailable. */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export interface DashboardTrendDay {
  date: string;
  focus_pct: number | null;
  drowsy_minutes: number | null;
  sessions: number;
}

export interface DashboardMasteryEntry {
  topic_id: number;
  topic: string;
  course_id: number;
  course_name: string;
  mastery_pct: number;
  attempts: number;
}

export interface DashboardSummary {
  /** IANA zone the days/streak were computed in. */
  timezone?: string;
  course_count: number;
  due_cards: number;
  focus_avg_7d: number | null;
  streak_days: number;
  trend: DashboardTrendDay[];
  mastery: DashboardMasteryEntry[];
}

export interface WeeklyRecapStats {
  days: number;
  session_count: number;
  total_minutes: number;
  avg_focus: number | null;
  drowsy_minutes: number;
  quizzes_taken: number;
  accuracy_pct: number | null;
  flashcards_reviewed: number;
  mastered_topics: number;
}

export interface StudySessionResponse {
  id: number;
  user_id: number;
  course_id: number;
  started_at: string;
  ended_at?: string | null;
  pomodoros: number;
  focus_avg?: number | null;
  drowsy_minutes?: number | null;
}

export interface StudySessionUpdateRequest {
  pomodoros?: number;
  focus_avg?: number;
  drowsy_minutes?: number;
  ended?: boolean;
}

export interface BreakEventResponse {
  id: number;
  session_id: number;
  user_id: number;
  break_type: string;
  outcome: string;
  cooldown_at_time_s: number;
  created_at: string;
}

export interface BreakEventCreateRequest {
  break_type: string;
  outcome: string;
  cooldown_at_time_s: number;
}

export interface BuddySettingsResponse {
  persona_pack: string;
  tone_mode: string;
  address_term: string;
  sensitivity: string;
  camera_enabled: boolean;
}

export interface BuddySettingsUpdateRequest {
  persona_pack?: string;
  tone_mode?: string;
  address_term?: string;
  sensitivity?: string;
  camera_enabled?: boolean;
}


