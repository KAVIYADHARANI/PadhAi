import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../contexts/ThemeContext";

vi.mock("../services/api", () => ({
  api: {
    getCourses: vi.fn(),
    getDashboardSummary: vi.fn(),
    createCourse: vi.fn(),
    deleteCourse: vi.fn(),
  },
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
    expect(screen.queryByText(/Streak/)).not.toBeInTheDocument();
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
    expect(screen.getByText("3-Day Streak")).toBeInTheDocument();
    expect(screen.queryByTestId("trend-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mastery-empty")).not.toBeInTheDocument();
  });

  it("shows placeholders, not demo numbers, when the summary request fails", async () => {
    vi.mocked(api.getDashboardSummary).mockRejectedValue(new Error("offline"));
    renderPage();
    await waitFor(() => expect(screen.getByTestId("due-cards")).toHaveTextContent("—"));
    expect(screen.getByTestId("focus-avg")).toHaveTextContent("—");
  });
});
