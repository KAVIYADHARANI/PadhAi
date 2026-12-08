/**
 * Standalone Rest & Break Countdown Timer Service.
 *
 * Tracks active rest/break periods initiated by user action or proactive fatigue reminders.
 * Provides live countdown telemetry (seconds remaining, progress percentage) across all views.
 */

export interface RestTimerState {
  isActive: boolean;
  totalDurationS: number;
  remainingS: number;
  reason: "drowsiness" | "look_away" | "manual";
}

export type RestTimerListener = (state: RestTimerState) => void;

class RestTimerService {
  private state: RestTimerState = {
    isActive: false,
    totalDurationS: 0,
    remainingS: 0,
    reason: "manual",
  };

  private intervalId: any = null;
  private listeners: Set<RestTimerListener> = new Set();

  public getState(): RestTimerState {
    return { ...this.state };
  }

  public subscribe(listener: RestTimerListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const current = this.getState();
    this.listeners.forEach((l) => l(current));
  }

  public startRest(
    durationS: number = 300,
    reason: "drowsiness" | "look_away" | "manual" = "drowsiness"
  ): void {
    this.stopInterval();

    this.state = {
      isActive: true,
      totalDurationS: Math.max(10, durationS),
      remainingS: Math.max(10, durationS),
      reason,
    };
    this.notify();

    this.intervalId = setInterval(() => {
      if (this.state.remainingS <= 1) {
        this.endRest();
      } else {
        this.state.remainingS -= 1;
        this.notify();
      }
    }, 1000);
  }

  public extendRest(extraS: number = 60): void {
    if (!this.state.isActive) return;
    this.state.totalDurationS += extraS;
    this.state.remainingS += extraS;
    this.notify();
  }

  public endRest(): void {
    this.stopInterval();
    this.state = {
      isActive: false,
      totalDurationS: 0,
      remainingS: 0,
      reason: "manual",
    };
    this.notify();
  }

  private stopInterval(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}

export const restTimer = new RestTimerService();
