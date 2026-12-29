import { signalManager } from "../buddy/signalManager";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QuizView } from "../components/QuizView";
import { ProgressView } from "../components/ProgressView";
import { CoursePage } from "../pages/CoursePage";
import { useRoute } from "../router";
import { api } from "../services/api";
import { Course, CourseProgress, QuizResponse, Topic } from "../types";

vi.mock("../services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getCourseTopics: vi.fn(),
      getCourseRoadmap: vi.fn().mockResolvedValue({ items: [] }),
      generateQuiz: vi.fn(),
      submitAttempt: vi.fn(),
      getCourseProgress: vi.fn(),
      getCourseDocuments: vi.fn(() => Promise.resolve([])),
      getLessonNotes: vi.fn(() => Promise.resolve([])),
      getBuddySettings: vi.fn(() => Promise.resolve({ address_term: "boss", tone_mode: "balanced" })),
      startStudySession: vi.fn(() => Promise.resolve({ id: 1, course_id: 1, pomodoros: 0 })),
      updateStudySession: vi.fn(() => Promise.resolve({ id: 1 })),
      recordBreakEvent: vi.fn(() => Promise.resolve({ id: 1 })),
      getWeeklyRecap: vi.fn(() => Promise.resolve({
        headline: "h", summary: "s", focus_highlight: "f", next_week_goal: "g",
        is_fallback: true, has_activity: false, stats: null,
      })),
    },
  };
});

// ResizeObserver mock for Recharts
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

describe("Quiz and Progress Views", () => {
  const mockCourse: Course = {
    id: 1,
    user_id: 10,
    name: "Computer Architecture",
    goal_days: 30,
    hours_per_day: 1.5,
    level: "intermediate",
    created_at: new Date().toISOString(),
  };

  const mockTopics: Topic[] = [
    { id: 101, course_id: 1, name: "Pipelining & Hazards" },
    { id: 102, course_id: 1, name: "Memory Hierarchy" },
  ];

  const mockQuiz: QuizResponse = {
    course_id: 1,
    topic_id: 101,
    questions: [
      {
        id: 1,
        course_id: 1,
        topic_id: 101,
        stem: "When do data hazards occur?",
        question_type: "mcq",
        options: [
          "When instructions depend on each other's data",
          "When cache lines are warm",
          "When clock cycles are synchronized",
          "When buses are idle",
        ],
        difficulty: 1.5,
      },
      {
        id: 2,
        course_id: 1,
        topic_id: 101,
        stem: "How does forwarding mitigate pipeline hazards?",
        question_type: "mcq",
        options: [
          "Bypasses results directly from ALU to subsequent stages",
          "Halts CPU clock",
          "Reloads instruction cache",
          "Flushes registers",
        ],
        difficulty: 1.5,
      },
    ],
  };

  const mockProgress: CourseProgress = {
    course_id: 1,
    topics: [
      {
        topic_id: 101,
        topic_name: "Pipelining & Hazards",
        score: 0.45,
        attempts_count: 7,
        updated_at: new Date().toISOString(),
      },
      {
        topic_id: 102,
        topic_name: "Memory Hierarchy",
        score: 0.55,
        attempts_count: 5,
        updated_at: new Date().toISOString(),
      },
    ],
    weak_topics: [101, 102],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("QuizView Component", () => {
    it("outside a lesson, asks from every topic of the subject and names topics without a question", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      vi.mocked(api.generateQuiz).mockResolvedValueOnce({
        course_id: 1, topic_id: null, topics_without_question: ["Buses"],
        questions: [mockQuiz.questions[0], { ...mockQuiz.questions[1], topic_id: 102 }],
      });
      vi.mocked(api.submitAttempt).mockResolvedValueOnce({
        id: 1, question_id: 1, selected_answer: "x", correct: true, answer: "When instructions depend on each other's data", explanation: "x",
        source_chunk_ids: [], new_mastery_score: 1, time_ms: 1, created_at: new Date().toISOString(),
      });
      render(<QuizView courseId={1} />);
      expect(await screen.findByRole("heading", { name: "Quiz on the whole subject" })).toBeInTheDocument();
      expect(screen.getByText("One question from each of the 2 topics.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Start quiz" }));

      expect(await screen.findByText("Pipelining & Hazards")).toBeInTheDocument();
      expect(api.generateQuiz).toHaveBeenLastCalledWith(1, null);
      expect(screen.getByText("No question this time for: Buses.")).toBeInTheDocument();
      fireEvent.click(screen.getByText("When instructions depend on each other's data"));
      fireEvent.click(screen.getByText("Submit Answer"));
      fireEvent.click(await screen.findByText("Next Question"));
      expect(screen.getByText("Memory Hierarchy")).toBeInTheDocument(); // each question names its topic
    });

    it("for one topic, asks only about it and offers no other topic", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      vi.mocked(api.generateQuiz).mockResolvedValueOnce(mockQuiz);
      render(<QuizView courseId={1} topicId={101} />);
      expect(await screen.findByRole("heading", { name: "Quiz on Pipelining & Hazards" })).toBeInTheDocument();
      expect(screen.queryByText("Memory Hierarchy")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Start quiz" }));
      await screen.findByText("Question 1 of 2");
      expect(api.generateQuiz).toHaveBeenLastCalledWith(1, 101);
    });

    it("says so when the lesson's topic is no longer in the course", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      render(<QuizView courseId={1} topicId={0} />);
      expect(await screen.findByRole("alert")).toHaveTextContent(/no longer in your course/);
      expect(screen.queryByRole("button", { name: "Start quiz" })).not.toBeInTheDocument();
    });

    it("starts quiz, renders question without persona banter, and submits answer", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      vi.mocked(api.generateQuiz).mockResolvedValueOnce(mockQuiz);
      vi.mocked(api.submitAttempt).mockResolvedValueOnce({
        id: 1,
        question_id: 1,
        selected_answer: "When instructions depend on each other's data",
        correct: true,
        answer: "When instructions depend on each other's data",
        explanation: "Data hazards occur when dependent instructions modify data in different stages.",
        source_chunk_ids: [12],
        new_mastery_score: 0.85,
        time_ms: 2200,
        created_at: new Date().toISOString(),
      });

      render(<QuizView courseId={1} topicId={101} />);

      await waitFor(() => {
        expect(screen.getByText("Start quiz")).toBeInTheDocument();
      });

      // Start quiz
      fireEvent.click(screen.getByText("Start quiz"));

      await waitFor(() => {
        expect(screen.getByText("Question 1 of 2")).toBeInTheDocument();
      });

      // Assert question stem is rendered neutrally
      expect(screen.getByText("When do data hazards occur?")).toBeInTheDocument();
      expect(
        screen.getByText("When instructions depend on each other's data")
      ).toBeInTheDocument();

      // Select option
      fireEvent.click(screen.getByText("When instructions depend on each other's data"));

      // Submit
      fireEvent.click(screen.getByText("Submit Answer"));

      await waitFor(() => {
        expect(screen.getByText("Correct!")).toBeInTheDocument();
      });

      expect(
        screen.getByText(/Data hazards occur when dependent instructions/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/New Topic Mastery: 85%/i)).toBeInTheDocument();
      // The result has no page number, only an internal chunk number, which must not be shown.
      expect(screen.queryByText(/chunk|grounded in/i)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /When instructions depend.*Correct answer/ })).toHaveClass("border-success");
      expect(screen.queryByText("Your answer")).not.toBeInTheDocument();
      expect(screen.getByText("Next Question")).toBeInTheDocument();
    });

    it("shows a notice when topics came from the heuristic fallback, and none otherwise", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce([
        { ...mockTopics[0], grouping_method: "heuristic" },
        { ...mockTopics[1], grouping_method: "llm" },
      ]);
      const { unmount } = render(<QuizView courseId={1} />);
      expect(await screen.findByTestId("heuristic-topics-notice")).toHaveTextContent(/AI was unavailable/);
      unmount();

      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(
        mockTopics.map((t) => ({ ...t, grouping_method: "llm" as const }))
      );
      render(<QuizView courseId={1} />);
      await waitFor(() => expect(screen.getByText("Quiz on the whole subject")).toBeInTheDocument());
      expect(screen.queryByTestId("heuristic-topics-notice")).not.toBeInTheDocument();
    });

    it("reports question_started, answer_submitted and miss events to the companion (I4)", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      vi.mocked(api.generateQuiz).mockResolvedValueOnce(mockQuiz);
      vi.mocked(api.submitAttempt).mockResolvedValueOnce({
        id: 1,
        question_id: 1,
        selected_answer: "Halts CPU clock",
        correct: false,
        answer: "When instructions depend on each other's data",
        explanation: "x",
        source_chunk_ids: [],
        new_mastery_score: 0.3,
        time_ms: 2200,
        created_at: new Date().toISOString(),
      });
      const onQuizEvent = vi.fn();

      render(<QuizView courseId={1} topicId={101} onQuizEvent={onQuizEvent} />);
      await waitFor(() => expect(screen.getByText("Start quiz")).toBeInTheDocument());
      fireEvent.click(screen.getByText("Start quiz"));
      await waitFor(() => expect(screen.getByText("Question 1 of 2")).toBeInTheDocument());
      expect(onQuizEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "question_started" }));

      fireEvent.click(screen.getByText("When cache lines are warm"));
      fireEvent.click(screen.getByText("Submit Answer"));
      await waitFor(() =>
        expect(onQuizEvent).toHaveBeenCalledWith(
          expect.objectContaining({ type: "miss", miss_count: 1, topic_name: "Pipelining & Hazards" })
        )
      );
      expect(onQuizEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "answer_submitted" }));
      expect(screen.getByRole("button", { name: /When cache lines are warm.*Your answer/ })).toHaveClass("border-error");
      expect(screen.getByRole("button", { name: /When instructions depend.*Correct answer/ })).toHaveClass("border-success");
    });
  });

  describe("ProgressView Component", () => {
    it("renders topic mastery scores and ranked weak topics", async () => {
      vi.mocked(api.getCourseProgress).mockResolvedValueOnce(mockProgress);
      const handlePractice = vi.fn();

      render(<ProgressView courseId={1} onPracticeTopic={handlePractice} />);

      expect(
        screen.getByText(/Computing deterministic topic mastery scores/i)
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("Topic Mastery Breakdown")).toBeInTheDocument();
      });

      // Metric summary cards
      expect(screen.getByText("50%")).toBeInTheDocument(); // Average mastery: (45 + 55) / 2 = 50%
      expect(screen.getByText("12")).toBeInTheDocument(); // Total attempts: 7 + 5 = 12
      expect(screen.getByText("2 Topics")).toBeInTheDocument(); // Focus areas count

      // Weak topics panel
      expect(screen.getByText("Priority #1")).toBeInTheDocument();
      expect(screen.getByText("Priority #2")).toBeInTheDocument();

      const quizMeButtons = screen.getAllByText("Quiz Me on This Topic");
      expect(quizMeButtons).toHaveLength(2);

      fireEvent.click(quizMeButtons[0]);
      expect(handlePractice).toHaveBeenCalledWith(101);
    });
  });

  describe("CoursePage Navigation Tabs", () => {
    // Tabs are addresses now, so render the page from the address, as the app does.
    const Routed = () => {
      const route = useRoute();
      return route.name === "course" || route.name === "lesson" ? <CoursePage course={mockCourse} route={route} /> : null;
    };
    beforeEach(() => {
      window.location.hash = `#/course/${mockCourse.id}/materials`;
    });

    it("switches tabs between Notes, Practise and Progress", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValueOnce(mockTopics);
      vi.mocked(api.getCourseProgress).mockResolvedValueOnce(mockProgress);

      render(<Routed />);

      expect(within(screen.getByRole("navigation", { name: "Course" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Today", "Progress", "Practise", "Notes"]);
      expect(screen.getByRole("button", { name: "Notes" })).toHaveAttribute("aria-current", "page");
      expect(screen.getByText("Your PDFs")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Practise" }));
      await waitFor(() => {
        expect(screen.getByText("Quiz on the whole subject")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "Progress" }));
      await waitFor(() => {
        expect(screen.getByText("Topic Mastery Breakdown")).toBeInTheDocument();
      });
    });

    it("goes back to the whole subject after a quiz on one weak topic", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValue(mockTopics);
      vi.mocked(api.getCourseProgress).mockResolvedValueOnce(mockProgress);
      render(<Routed />);
      fireEvent.click(screen.getByRole("button", { name: "Progress" }));
      fireEvent.click((await screen.findAllByText("Quiz Me on This Topic"))[0]);
      expect(await screen.findByRole("heading", { name: "Quiz on Pipelining & Hazards" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Whole subject quiz" }));
      expect(await screen.findByRole("heading", { name: "Quiz on the whole subject" })).toBeInTheDocument();
    });

    it("turns the camera off when the student leaves the course", () => {
      const stop = vi.spyOn(signalManager, "stop");
      render(<Routed />).unmount();
      expect(stop).toHaveBeenCalled();
      stop.mockRestore();
    });

    it("keeps the companion mounted across tabs and lessons so the study session is not restarted (I4)", async () => {
      vi.mocked(api.getCourseTopics).mockResolvedValue(mockTopics);
      render(<Routed />);

      const panel = screen.getByTestId("buddy-panel");
      const timer = screen.getByText(/Study:/);

      fireEvent.click(screen.getByRole("button", { name: "Practise" }));
      await waitFor(() => expect(screen.getByText("Quiz on the whole subject")).toBeInTheDocument());
      // Same nodes, still shown: the timer is on every course screen.
      expect(screen.getByTestId("buddy-panel")).toBe(panel);
      expect(screen.getByText(/Study:/)).toBe(timer);
      expect(panel).not.toHaveAttribute("hidden");
      expect(panel).toContainElement(screen.getByText("Camera Off"));

      // One card at all times: nothing makes her small.
      expect(screen.queryByRole("button", { name: "Minimize companion" })).not.toBeInTheDocument();

      act(() => {
        window.location.hash = `#/course/${mockCourse.id}/lesson/1/t1`;
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      await waitFor(() => expect(panel).toHaveAttribute("hidden"));
      expect(screen.getByText(/Study:/)).toBe(timer);
    });
  });
});
