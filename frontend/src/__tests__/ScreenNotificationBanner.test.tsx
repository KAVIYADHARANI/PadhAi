import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ScreenNotificationBanner } from "../components/buddy/ScreenNotificationBanner";
import { reminderManager } from "../buddy/reminderManager";
import { restTimer } from "../buddy/restTimer";
import { MASCOT_NAME } from "../brand";

describe("ScreenNotificationBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reminderManager.dismiss();
    restTimer.endRest();
  });

  afterEach(() => {
    vi.useRealTimers();
    reminderManager.dismiss();
    restTimer.endRest();
  });

  it("renders nothing when inactive", () => {
    const { container } = render(<ScreenNotificationBanner />);
    expect(container.firstChild).toBeNull();
  });

  it("renders drowsiness notification immediately with Take 5m Rest action", () => {
    render(<ScreenNotificationBanner />);

    act(() => {
      reminderManager.triggerReminder(
        "drowsiness",
        "Take a quick break if you're feeling tired."
      );
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Take Some Rest")).toBeInTheDocument();
    expect(
      screen.getByText("Take a quick break if you're feeling tired.")
    ).toBeInTheDocument();
    expect(screen.getByText("Take 5m Rest")).toBeInTheDocument();
  });

  it("renders look away distraction notification immediately", () => {
    render(<ScreenNotificationBanner />);

    act(() => {
      reminderManager.triggerReminder(
        "look_away",
        "Hey, shall we get back to this topic?"
      );
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Focus Check")).toBeInTheDocument();
    expect(
      screen.getByText("Hey, shall we get back to this topic?")
    ).toBeInTheDocument();
    expect(screen.getByText("Refocus & Study")).toBeInTheDocument();
  });

  it("starts rest countdown timer on screen when Take 5m Rest is clicked", () => {
    render(<ScreenNotificationBanner />);

    act(() => {
      reminderManager.triggerReminder(
        "drowsiness",
        "Take a quick break if you're feeling tired."
      );
    });

    const takeRestBtn = screen.getByText("Take 5m Rest");
    act(() => {
      fireEvent.click(takeRestBtn);
    });

    // Alert closes and active Rest Break Timer appears
    expect(screen.getByText(`${MASCOT_NAME} • Rest Break`)).toBeInTheDocument();
    expect(screen.getByText("05:00")).toBeInTheDocument();
    expect(screen.getByText("Rest time remaining")).toBeInTheDocument();

    // Advance 5 seconds
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText("04:55")).toBeInTheDocument();

    // End break early
    const resumeBtn = screen.getByText("Resume Study");
    act(() => {
      fireEvent.click(resumeBtn);
    });

    expect(screen.queryByText(`${MASCOT_NAME} • Rest Break`)).not.toBeInTheDocument();
  });

  it("keeps drowsiness alert visible when eyes reopen and focus restores", () => {
    render(<ScreenNotificationBanner />);

    // Simulate possible_drowsiness firing (even with a non-epoch timestamp)
    act(() => {
      reminderManager.handleFocusEvent({
        type: "possible_drowsiness",
        state: "drowsy",
        lookAwayDurationS: 0,
        timestamp: 5000,
      });
    });

    expect(screen.getByRole("alert")).toBeInTheDocument();

    // Immediately reopening eyes emits state_changed -> focused
    act(() => {
      reminderManager.handleFocusEvent({
        type: "state_changed",
        state: "focused",
        lookAwayDurationS: 0,
        timestamp: 5125,
      });
    });

    // Alert must remain visible so the learner can see and act on it
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
