import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MASCOT_NAME } from "../brand";
import { LessonView } from "../components/LessonView";
import { api, ApiError } from "../services/api";
import { speechService } from "../services/voice";
import { Course, Lesson, LessonProgress, RoadmapItem } from "../types";

vi.mock("../services/api", () => ({
  api: {
    getLesson: vi.fn(),
    getCourseTopics: vi.fn(),
    generateLesson: vi.fn(),
    getLessonProgress: vi.fn(),
    updateLessonProgress: vi.fn(),
    sendLessonChatMessage: vi.fn(),
    getCourseFlashcards: vi.fn(),
    getDueFlashcards: vi.fn(),
    getLessonNotes: vi.fn(() => Promise.resolve([])),
    saveLessonNote: vi.fn(() => Promise.resolve({})),
  },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

describe("LessonView Component", () => {
  const mockCourse: Course = {
    id: 1,
    user_id: 10,
    name: "Linear Algebra",
    goal_days: 14,
    hours_per_day: 1.0,
    level: "beginner",
    created_at: new Date().toISOString(),
  };

  const mockRoadmapItem: RoadmapItem = {
    id: 1,
    course_id: 1,
    day: 1,
    topic_id: 101,
    topic_name: "Vector Spaces",
    title: "Day 1: Vector Fundamentals",
    learning_objectives: ["Understand vector addition", "Apply scalar multiplication"],
    tasks: [
      {
        id: "d1_t1",
        task: "Read vector addition and span",
        estimated_minutes: 30,
        completed: false,
      },
    ],
    estimated_minutes: 60,
    completed: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const mockLesson: Lesson = {
    id: 5,
    course_id: 1,
    roadmap_item_id: 1,
    task_id: "d1_t1",
    user_id: 10,
    title: "Mastering Vector Spaces and Subspaces",
    estimated_minutes: 30,
    content: {
      title: "Mastering Vector Spaces and Subspaces",
      introduction: "Vectors provide the mathematical foundation for machine learning.",
      prerequisites: ["High school algebra"],
      sections: [
        {
          id: "sec_1",
          title: "Definition of a Vector Space",
          content: "A vector space V satisfies 8 closure and associativity axioms.",
          key_concepts: ["Axioms", "Closure under addition"],
          code_snippet: "import numpy as np\nv = np.array([1, 2, 3])",
          source_citations: ["[doc p.1]"],
        },
      ],
      key_terms: [
        { term: "Linear Combination", definition: "Sum of scaled vectors." },
      ],
      worked_examples: [
        {
          problem: "Check if [0, 0] is in the subspace.",
          step_by_step_solution: ["A subspace must contain the zero vector.", "[0, 0] is present."],
          explanation: "Zero vector test passed.",
        },
      ],
      misconceptions: [
        {
          misconception: "Any set of vectors is a subspace.",
          correction: "It must be closed under addition and scaling.",
          explanation: "Lines not passing through origin fail zero-vector test.",
        },
      ],
      summary: "Vector spaces encapsulate linear combinations.",
      takeaways: ["Must contain origin.", "Closed under scaling."],
      exercises: [
        {
          id: "ex_1",
          prompt: "Verify if the set of 2x2 symmetric matrices forms a subspace.",
          exercise_type: "conceptual",
          difficulty: "medium",
          hints: ["Hint 1: Check zero matrix", "Hint 2: Sum of two symmetric matrices"],
          solution: "Yes, symmetric matrices form a valid subspace.",
          explanation: "Addition and scalar multiples preserve symmetry.",
        },
      ],
      self_check_questions: [
        {
          id: "q_1",
          question: "Which element must every vector space contain?",
          options: ["Identity matrix", "Zero vector", "Unit vector", "Null space"],
          answer: "Zero vector",
          explanation: "Zero vector is the additive identity required by axioms.",
        },
      ],
      deeper_learning: ["Hilbert Spaces and Inner Product spaces."],
    },
    web_resources: [
      {
        title: "Vector Space Reference",
        url: "https://en.wikipedia.org/wiki/Vector_space",
        domain: "en.wikipedia.org",
        snippet: "Comprehensive guide to vector spaces and axioms.",
        relevance_reason: "Primary theoretical reference.",
        learning_objective: "Understand vector addition",
        level: "beginner",
        verified: true,
      },
    ],
    youtube_resources: [
      {
        video_id: "k7RM-ot2NWY",
        title: "Essence of Linear Algebra - Vector Spaces",
        channel_name: "3Blue1Brown",
        thumbnail_url: "https://img.youtube.com/vi/k7RM-ot2NWY/hqdefault.jpg",
        duration: "14 mins",
        video_url: "https://www.youtube.com/watch?v=k7RM-ot2NWY",
        embed_url: "https://www.youtube-nocookie.com/embed/k7RM-ot2NWY",
        relevance_reason: "Geometric intuition for vectors and span.",
      },
    ],
    exercises: [],
    sources: [
      {
        document_id: 1,
        document_name: "algebra_notes.pdf",
        page: 1,
      },
    ],
    status: "ready",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const mockProgress: LessonProgress = {
    id: 12,
    lesson_id: 5,
    user_id: 10,
    course_id: 1,
    sections_completed: [],
    exercises_completed: {},
    quiz_score: null,
    quiz_completed: false,
    completed: false,
    time_spent_seconds: 0,
    reflection: null,
    updated_at: new Date().toISOString(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getLesson).mockResolvedValue(mockLesson);
    vi.mocked(api.getLessonProgress).mockResolvedValue(mockProgress);
    vi.mocked(api.updateLessonProgress).mockImplementation(async (_, __, ___, payload) => ({
      ...mockProgress,
      sections_completed: payload.section_completed ? ["sec_1"] : [],
      completed: payload.completed ?? false,
    }));
  });

  it("renders lesson details, sections, and progress percentage", async () => {
    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Mastering Vector Spaces and Subspaces")).toBeInTheDocument();
      expect(screen.getByText("Definition of a Vector Space")).toBeInTheDocument();
      expect(screen.getByText("Linear Combination")).toBeInTheDocument();
    });
  });

  it("keeps typed notes while the student looks at another part", async () => {
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit notes" }));
    fireEvent.change(screen.getByRole("textbox", { name: "My notes" }), { target: { value: "My own words" } });

    fireEvent.click(screen.getByRole("button", { name: "Lesson" }));
    expect(screen.queryByRole("textbox", { name: "My notes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "My notes" }));
    expect(screen.getByRole("textbox", { name: "My notes" })).toHaveValue("My own words");
  });

  it("sends the earlier messages with a follow-up question", async () => {
    vi.mocked(api.sendLessonChatMessage).mockResolvedValue({
      reply: "A set.", clean_answer: "A set.", sources: [], citations: [], tone: "patient",
    });
    render(
      <LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />
    );
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^Ask ${MASCOT_NAME}`) }));
    const send = async (text: string) => {
      const input = screen.getByPlaceholderText(/Ask a question about/);
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
      await screen.findByText(text);
    };
    await send("What is a span?");
    await screen.findByText("A set.");
    await send("Explain more");
    expect(vi.mocked(api.sendLessonChatMessage).mock.calls[1][3]).toEqual({
      message: "Explain more",
      history: [
        { role: "user", content: "What is a span?" },
        { role: "assistant", content: "A set." },
      ],
    });
  });

  it("tells the tutor which section is open, so \"this\" has a meaning", async () => {
    vi.mocked(api.sendLessonChatMessage).mockClear().mockResolvedValue({
      reply: "Simple.", clean_answer: "Simple.", sources: [], citations: [], tone: "patient",
    });
    render(
      <LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />
    );
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^Ask ${MASCOT_NAME}`) }));
    const ask = async (calls: number) => {
      const input = screen.getByPlaceholderText(/Ask a question about/);
      fireEvent.change(input, { target: { value: "Explain this" } });
      fireEvent.submit(input.closest("form")!);
      await waitFor(() => expect(api.sendLessonChatMessage).toHaveBeenCalledTimes(calls));
      await waitFor(() => expect(screen.getAllByText("Simple.")).toHaveLength(calls));
      return vi.mocked(api.sendLessonChatMessage).mock.calls[calls - 1][3].current_section_title;
    };
    expect(await ask(1)).toBeUndefined(); // the introduction is open
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(await ask(2)).toBe("Definition of a Vector Space");
  });

  it("toggles section reading completion status", async () => {
    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Next step" }));
    await waitFor(() => {
      expect(screen.getByText("Mark as Read")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Mark as Read"));

    await waitFor(() => {
      expect(api.updateLessonProgress).toHaveBeenCalledWith(
        1,
        1,
        "d1_t1",
        expect.objectContaining({ section_id: "sec_1", section_completed: true })
      );
    });
  });

  it("switches to exercises tab and reveals progressive hints", async () => {
    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    fireEvent.click(await screen.findByRole("button", { name: /^Practice Exercises/ }));

    await waitFor(() => {
      expect(screen.getByText(/Verify if the set of 2x2 symmetric matrices/)).toBeInTheDocument();
      expect(screen.getByText("Get Hint 1 of 2")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("Get Hint 1 of 2"));

    await waitFor(() => {
      expect(screen.getByText("Hint 1: Check zero matrix")).toBeInTheDocument();
    });
  });

  it("calls onLessonCompleted callback when lesson is marked complete", async () => {
    const onCompletedMock = vi.fn();
    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
        onLessonCompleted={onCompletedMock}
      />
    );

    // Finishing is the main button on the last step: walk there.
    let next = await screen.findByRole("button", { name: "Next step" });
    while (screen.queryByRole("button", { name: "Next step" })) {
      next = screen.getByRole("button", { name: "Next step" });
      fireEvent.click(next);
    }
    fireEvent.click(screen.getByRole("button", { name: /Finish lesson/ }));

    await waitFor(() => {
      expect(api.updateLessonProgress).toHaveBeenCalledWith(
        1,
        1,
        "d1_t1",
        expect.objectContaining({ completed: true })
      );
      expect(onCompletedMock).toHaveBeenCalled();
    });
  });

  it("auto-generates lesson on 404 and does not trigger duplicate generation calls on repeated renders", async () => {
    vi.mocked(api.getLesson).mockRejectedValue(new ApiError(404, "Lesson not found"));
    vi.mocked(api.generateLesson).mockResolvedValue(mockLesson);

    const { rerender } = render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    // Re-render immediately (as in React 18 strict mode double-invoking effects)
    rerender(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Mastering Vector Spaces and Subspaces")).toBeInTheDocument();
    });

    // Exactly one generateLesson call was made despite 404 and re-render
    expect(api.generateLesson).toHaveBeenCalledTimes(1);
    expect(api.generateLesson).toHaveBeenCalledWith(1, 1, "d1_t1", false);
  });

  it("displays error state with retry button when lesson generation fails and terminates loading spinner", async () => {
    vi.mocked(api.getLesson).mockRejectedValue(new ApiError(404, "Lesson not found"));
    vi.mocked(api.generateLesson).mockRejectedValue(new ApiError(500, "Server generation error"));

    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );

    // Spinner disappears and error message with Retry appears
    await waitFor(() => {
      expect(screen.getByText("Server generation error")).toBeInTheDocument();
      expect(screen.getByText("Retry")).toBeInTheDocument();
      expect(screen.queryByText("Generating Grounded Study Lesson...")).not.toBeInTheDocument();
      expect(screen.queryByText("Loading Lesson...")).not.toBeInTheDocument();
    });

    // Clicking Retry attempts generation again
    vi.mocked(api.generateLesson).mockResolvedValue(mockLesson);
    fireEvent.click(screen.getByText("Retry"));

    await waitFor(() => {
      expect(screen.getByText("Mastering Vector Spaces and Subspaces")).toBeInTheDocument();
    });
  });

  it("takes a spoken question, and late words do not refill the box after sending", async () => {
    let mic: any;
    const Original = (window as any).SpeechRecognition;
    (window as any).SpeechRecognition = class {
      constructor() { mic = this; }
      start() { (this as any).onstart(); }
      stop() {}
      abort() {}
    };
    vi.mocked(api.sendLessonChatMessage).mockResolvedValue({ reply: "A set.", clean_answer: "A set.", sources: [], citations: [], tone: "patient" });
    try {
      render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Start microphone" }));
      const heard = (text: string) => act(() => mic.onresult?.({ resultIndex: 0, results: [[{ transcript: text }]] }));
      heard("what is a basis");
      const box = screen.getByLabelText("Ask about this lesson");
      expect(box).toHaveValue("what is a basis");
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Ask ${MASCOT_NAME}`) }));
      heard("what is a basis please");
      expect(await screen.findByText("A set.")).toBeInTheDocument();
      expect(box).toHaveValue("");
      expect(api.sendLessonChatMessage).toHaveBeenCalledTimes(1);
    } finally {
      (window as any).SpeechRecognition = Original;
    }
  });

  it("shows a failed question as an error, not as a tutor reply", async () => {
    vi.mocked(api.sendLessonChatMessage).mockRejectedValue(new ApiError(429, "Daily limit reached"));
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    const input = await screen.findByPlaceholderText(/Ask a question about/);
    fireEvent.change(input, { target: { value: "Why?" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("Daily limit reached");
  });

  it("marks a wrong choice with words and offers the next lesson once complete", async () => {
    const open = vi.fn();
    vi.mocked(api.getLessonProgress).mockResolvedValue({ ...mockProgress, completed: true });
    vi.mocked(api.updateLessonProgress).mockResolvedValue({ ...mockProgress, completed: true });
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} nextLesson={{ title: "Bases", open }} />);
    await screen.findByRole("button", { name: "Next step" });
    while (screen.queryByRole("button", { name: "Next step" })) fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    fireEvent.click(screen.getByRole("button", { name: "Unit vector" }));
    fireEvent.click(screen.getByText("Submit Knowledge Check"));
    expect(await screen.findByRole("button", { name: /Unit vector/ })).toHaveTextContent("Your answer");
    fireEvent.click(screen.getByRole("button", { name: /Next lesson: Bases/ }));
    expect(open).toHaveBeenCalledOnce();
  });

  it("says when the reflection was not saved and keeps the text", async () => {
    vi.mocked(api.updateLessonProgress).mockRejectedValue(new ApiError(500, "Server down"));
    render(
      <LessonView
        course={mockCourse}
        roadmapItem={mockRoadmapItem}
        taskId="d1_t1"
        onBackToRoadmap={vi.fn()}
      />
    );
    fireEvent.click(await screen.findByText("Reflection"));
    const box = await screen.findByRole("textbox");
    fireEvent.change(box, { target: { value: "My own notes" } });
    fireEvent.click(screen.getByText("Save Reflection"));

    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: Server down");
    expect(box).toHaveValue("My own notes");
  });

  it("resizes the teacher panel from the divider, within limits", async () => {
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    const divider = await screen.findByRole("separator", { name: "Resize teacher panel" });
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "43");
    for (let i = 0; i < 20; i++) fireEvent.keyDown(divider, { key: "ArrowLeft" });
    expect(divider).toHaveAttribute("aria-valuenow", "22");
  });

  it("mutes her from inside the lesson, in step with the other mute buttons", async () => {
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    expect((await screen.findAllByRole("button", { name: "Read aloud" }))[0]).toBeEnabled();
    fireEvent.click(screen.getAllByRole("button", { name: "Mute voice" })[0]);
    expect(speechService.getMuted()).toBe(true);
    // Reading aloud would do nothing while muted, so it is not offered.
    screen.getAllByRole("button", { name: "Read aloud" }).forEach((b) => expect(b).toBeDisabled());
    act(() => speechService.setMuted(false)); // as the button on another screen does
    expect(screen.getAllByRole("button", { name: "Mute voice" })[0]).toBeInTheDocument();
    screen.getAllByRole("button", { name: "Read aloud" }).forEach((b) => expect(b).toBeEnabled());
  });

  it("has a quiz on this lesson's topic only, without leaving the lesson", async () => {
    vi.mocked(api.getCourseTopics).mockResolvedValue([{ id: 101, course_id: 1, name: "Vector Spaces" }, { id: 102, course_id: 1, name: "Matrices" }]);
    const hash = window.location.hash;
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Topic quiz" }));
    expect(await screen.findByRole("heading", { name: "Quiz on Vector Spaces" })).toBeInTheDocument();
    expect(screen.queryByText("Matrices")).not.toBeInTheDocument();
    expect(window.location.hash).toBe(hash);
  });

  it("has flashcards on this lesson's topic only, without leaving the lesson", async () => {
    vi.mocked(api.getCourseTopics).mockResolvedValue([{ id: 101, course_id: 1, name: "Vector Spaces" }, { id: 102, course_id: 1, name: "Matrices" }]);
    vi.mocked(api.getCourseFlashcards).mockResolvedValue({ cards: [], total_count: 0, due_count: 0 });
    vi.mocked(api.getDueFlashcards).mockResolvedValue([]);
    const hash = window.location.hash;
    render(<LessonView course={mockCourse} roadmapItem={mockRoadmapItem} taskId="d1_t1" onBackToRoadmap={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Topic flashcards" }));
    expect(await screen.findByRole("heading", { name: "Flashcards on Vector Spaces" })).toBeInTheDocument();
    expect(screen.queryByText("Matrices")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Take a Quiz" }));
    expect(await screen.findByRole("heading", { name: "Quiz on Vector Spaces" })).toBeInTheDocument();
    expect(window.location.hash).toBe(hash);
  });
});
