import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/api", () => ({
  api: { getWeeklyRecap: vi.fn() },
}));

import { api } from "../services/api";
import { WeeklyRecapCard } from "../components/WeeklyRecapCard";

const text = {
  headline: "Solid progress: 50 minutes logged this week!",
  summary: "You completed 1 study sessions and 4 quiz questions with good dedication.",
  focus_highlight: "Focus data was not recorded this week.",
  next_week_goal: "Review due flashcards daily.",
  is_fallback: true,
};

describe("WeeklyRecapCard (I3)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("calls the recap endpoint and shows the measured numbers", async () => {
    vi.mocked(api.getWeeklyRecap).mockResolvedValue({
      ...text,
      has_activity: true,
      stats: {
        days: 7,
        session_count: 1,
        total_minutes: 50,
        avg_focus: null,
        drowsy_minutes: 0,
        quizzes_taken: 4,
        accuracy_pct: 75,
        flashcards_reviewed: 3,
        mastered_topics: 0,
      },
    });
    render(<WeeklyRecapCard courseId={7} />);

    expect(await screen.findByText(text.headline)).toBeInTheDocument();
    expect(api.getWeeklyRecap).toHaveBeenCalledWith(7);
    expect(screen.getByText("50 min")).toBeInTheDocument();
    expect(screen.getByText("75%")).toBeInTheDocument();
    // Missing focus is reported as missing, never as an invented percentage.
    expect(screen.getByText("Not recorded")).toBeInTheDocument();
  });

  it("shows an empty state when nothing was recorded", async () => {
    vi.mocked(api.getWeeklyRecap).mockResolvedValue({ ...text, has_activity: false, stats: null });
    render(<WeeklyRecapCard courseId={7} />);
    expect(await screen.findByTestId("weekly-recap-empty")).toBeInTheDocument();
    expect(screen.queryByText(text.headline)).not.toBeInTheDocument();
  });

  it("shows an error message when the request fails", async () => {
    vi.mocked(api.getWeeklyRecap).mockRejectedValue(new Error("Daily LLM limit reached"));
    render(<WeeklyRecapCard courseId={7} />);
    expect(await screen.findByText("Daily LLM limit reached")).toBeInTheDocument();
  });
});
