import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuddyEngineSnapshot } from "../buddy/types";

vi.mock("../services/api", () => ({
  api: {
    startStudySession: vi.fn(),
    updateStudySession: vi.fn(),
  },
}));

import { api } from "../services/api";
import { useBuddyEngine } from "../hooks/useBuddyEngine";
import { buildSessionUpdate, useStudySessionSync } from "../hooks/useStudySessionSync";

const baseSnapshot = {
  pomodoro_completed_count: 0,
  focus_avg: null,
  focus_samples: 0,
  drowsy_minutes: 0,
  study_mode: "camera_off",
} as unknown as BuddyEngineSnapshot;

describe("buildSessionUpdate (I4: only measured numbers are sent)", () => {
  it("omits focus_avg and drowsy_minutes when nothing was measured", () => {
    expect(buildSessionUpdate(baseSnapshot)).toEqual({ pomodoros: 0 });
  });

  it("still sends what was measured after the camera is stopped", () => {
    const snap = { ...baseSnapshot, focus_avg: 0.6, focus_samples: 12, study_mode: "camera_off" } as BuddyEngineSnapshot;
    expect(buildSessionUpdate(snap)).toEqual({ pomodoros: 0, focus_avg: 0.6, drowsy_minutes: 0 });
  });

  it("includes measured focus and the ended flag", () => {
    const snap = { ...baseSnapshot, focus_avg: 0.6, focus_samples: 12, study_mode: "screen" } as BuddyEngineSnapshot;
    expect(buildSessionUpdate(snap, true)).toEqual({
      pomodoros: 0,
      focus_avg: 0.6,
      drowsy_minutes: 0,
      ended: true,
    });
  });
});

describe("real engine with the camera never turned on", () => {
  it("has no focus number to save, even after studying", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useBuddyEngine());
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.snapshot.state).toBe("studying");
    expect(buildSessionUpdate(result.current.snapshot)).toEqual({ pomodoros: 0 });
    vi.useRealTimers();
  });
});

describe("useStudySessionSync (I4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    vi.mocked(api.startStudySession).mockResolvedValue({ id: 42, course_id: 1, pomodoros: 0 } as never);
    vi.mocked(api.updateStudySession).mockResolvedValue({} as never);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not create a session when unmounted before the start delay (StrictMode double mount)", () => {
    const { unmount } = renderHook(() => useStudySessionSync(1, baseSnapshot, { startDelayMs: 1000 }));
    unmount();
    vi.advanceTimersByTime(5000);
    expect(api.startStudySession).not.toHaveBeenCalled();
  });

  it("starts once, syncs on pomodoro completion and ends on unmount", async () => {
    const { result, rerender, unmount } = renderHook(
      ({ snap }) => useStudySessionSync(1, snap, { startDelayMs: 1000 }),
      { initialProps: { snap: baseSnapshot } }
    );
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(api.startStudySession).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(42);

    rerender({ snap: { ...baseSnapshot, pomodoro_completed_count: 1 } as BuddyEngineSnapshot });
    expect(api.updateStudySession).toHaveBeenCalledWith(42, { pomodoros: 1 });

    unmount();
    expect(api.updateStudySession).toHaveBeenLastCalledWith(
      42,
      { pomodoros: 1, ended: true },
      { keepalive: false }
    );
  });
});
