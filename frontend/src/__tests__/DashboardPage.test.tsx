import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../contexts/ThemeContext";

vi.mock("../services/api", () => ({
  api: {
    getCourses: vi.fn(),
    getDashboardSummary: vi.fn(),
    createCourse: vi.fn(),
    deleteCourse: vi.fn(),
    getCourseRoadmap: vi.fn(),
    getCourseTopics: vi.fn(),
  },
}));

vi.mock("../components/buddy/CompanionChat", () => ({
  CompanionChat: ({ courseId, initialMessage }: { courseId: number; initialMessage?: string }) => <div data-testid="home-chat">{courseId}: {initialMessage}</div>,
}));

import { api } from "../services/api";
import { DashboardPage } from "../pages/DashboardPage";

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const emptyTrend = Array.from({ length: 7 }, (_, i) => ({
  date: `2026-12-0${i + 4}`,
  focus_pct: null,
  drowsy_minutes: null,
  sessions: 0,
}));

const renderPage = () =>
  render(
    <ThemeProvider>
      <DashboardPage onSelectCourse={vi.fn()} />
    </ThemeProvider>
  );

describe("DashboardPage (I2: real data only)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.getCourses).mockResolvedValue([]);
    vi.mocked(api.getCourseRoadmap).mockResolvedValue({ items: [] } as never);
  });

  it("shows empty states and no invented numbers for a new user", async () => {
    vi.mocked(api.getDashboardSummary).mockResolvedValue({
      course_count: 0,
      due_cards: 0,
      focus_avg_7d: null,
      streak_days: 0,
      trend: emptyTrend,
      mastery: [],
    });
    renderPage();

    expect(await screen.findByTestId("trend-empty")).toBeInTheDocument();
    expect(screen.getByTestId("mastery-empty")).toBeInTheDocument();
    expect(screen.getByTestId("focus-avg")).toHaveTextContent("—");
    expect(screen.getByTestId("due-cards")).toHaveTextContent("0");
    expect(screen.queryByText(/Days in a row/)).not.toBeInTheDocument();
    expect(screen.queryByText("89%")).not.toBeInTheDocument();
    expect(screen.queryByText("Core Principles")).not.toBeInTheDocument();
  });

  it("shows the summary's measured values", async () => {
    vi.mocked(api.getDashboardSummary).mockResolvedValue({
      course_count: 2,
      due_cards: 5,
      focus_avg_7d: 0.734,
      streak_days: 3,
      trend: emptyTrend.map((d, i) => (i === 6 ? { ...d, focus_pct: 73.4, sessions: 1 } : d)),
      mastery: [
        { topic_id: 1, topic: "Pipelines", course_id: 1, course_name: "Arch", mastery_pct: 62, attempts: 3 },
      ],
    });
    renderPage();

    await waitFor(() => expect(screen.getByTestId("due-cards")).toHaveTextContent("5"));
    expect(screen.getByTestId("focus-avg")).toHaveTextContent("73%");
    expect(screen.getByText("Days in a row").nextSibling).toHaveTextContent("3 days");
    expect(screen.queryByTestId("trend-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mastery-empty")).not.toBeInTheDocument();
  });

  it("shows placeholders, not demo numbers, when the summary request fails", async () => {
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    renderPage();
    await waitFor(() => expect(screen.getByTestId("due-cards")).toHaveTextContent("—"));
    expect(screen.getByTestId("focus-avg")).toHaveTextContent("—");
  });

  it("gives a new student one main button and the tutor", async () => {
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    const { container } = renderPage();
    expect(await screen.findByRole("heading", { name: "No courses yet" })).toBeInTheDocument();
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(container.querySelector("img.opacity-100")).toHaveAttribute("data-pose", "explaining");
  });

  it("names the course its one main button opens, with the tutor waiting", async () => {
    const course = { id: 1, user_id: 1, name: "Arch", goal_days: 10, hours_per_day: 1, level: "beginner", created_at: "2026-12-01T00:00:00Z" } as const;
    vi.mocked(api.getCourses).mockResolvedValue([course]);
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("Summary is down"));
    const { container } = renderPage();
    expect(await screen.findByRole("heading", { name: "Carry on with Arch" })).toBeInTheDocument();
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^Open Arch/ })).toHaveClass("btn-primary");
    expect(container.querySelector("img.opacity-100")).toHaveAttribute("data-pose", "idle");
    expect(screen.getByRole("alert")).toHaveTextContent("Summary is down");
  });

  it("sends the student straight to today's first unfinished task", async () => {
    const course = { id: 1, user_id: 1, name: "Arch", goal_days: 10, hours_per_day: 1, level: "beginner", created_at: "2026-12-01T00:00:00Z" } as const;
    vi.mocked(api.getCourses).mockResolvedValue([course]);
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    vi.mocked(api.getCourseRoadmap).mockResolvedValue({
      items: [{ id: 7, tasks: [{ id: "a", task: "Done one", completed: true }, { id: "b", task: "Pipelines basics", completed: false }] }],
    } as never);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Start today's lesson/ }));
    expect(window.location.hash).toBe("#/course/1/lesson/7/b");
    window.location.hash = "";
  });

  it("finds the course for a question typed on home and sends it", async () => {
    const course = { id: 1, user_id: 1, name: "Arch", goal_days: 10, hours_per_day: 1, level: "beginner", created_at: "2026-12-01T00:00:00Z" } as const;
    vi.mocked(api.getCourses).mockResolvedValue([course, { ...course, id: 2, name: "FPGA" }]);
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    vi.mocked(api.getCourseTopics).mockImplementation(async (id) => (id === 2 ? ([{ name: "Lookup tables" }] as never) : []));
    renderPage();
    fireEvent.change(await screen.findByRole("textbox", { name: "Ask me anything" }), { target: { value: "what are lookup tables" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByTestId("home-chat")).toHaveTextContent("2: what are lookup tables");
    expect(screen.getByText("From your FPGA notes")).toBeInTheDocument();
  });

  it("starts the tutor as a small button on a phone and remembers that she was opened", async () => {
    window.innerWidth = 390;
    localStorage.removeItem("tutor_open_small");
    try {
      const course = { id: 1, user_id: 1, name: "Arch", goal_days: 10, hours_per_day: 1, level: "beginner", created_at: "2026-12-01T00:00:00Z" } as const;
      vi.mocked(api.getCourses).mockResolvedValue([course]);
      vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
      const first = renderPage();
      const small = await screen.findByRole("button", { name: "Ask a question" });
      expect(screen.queryByRole("textbox", { name: "Ask me anything" })).not.toBeInTheDocument();
      fireEvent.click(small);
      expect(screen.getByRole("textbox", { name: "Ask me anything" })).toBeInTheDocument();
      first.unmount();
      renderPage();
      expect(await screen.findByRole("textbox", { name: "Ask me anything" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Hide question box" }));
      expect(screen.queryByRole("textbox", { name: "Ask me anything" })).not.toBeInTheDocument();
    } finally {
      window.innerWidth = 1440;
      localStorage.removeItem("tutor_open_small");
    }
  });

  it("has a microphone for asking by voice", async () => {
    const course = { id: 1, user_id: 1, name: "Arch", goal_days: 10, hours_per_day: 1, level: "beginner", created_at: "2026-12-01T00:00:00Z" } as const;
    vi.mocked(api.getCourses).mockResolvedValue([course]);
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Start microphone" }));
    expect(await screen.findByRole("button", { name: "Stop microphone" })).toBeInTheDocument();
  });

  it("does not call a failed load an empty account", async () => {
    vi.mocked(api.getCourses).mockRejectedValue(new Error("Server said no"));
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    renderPage();
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("Server said no");
    expect(screen.queryByText("No courses yet")).not.toBeInTheDocument();
  });
});
