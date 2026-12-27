import type { ReminderType } from "../../buddy/reminderManager";
import type { BuddyState } from "../../buddy/types";

export type Pose = "idle" | "explaining" | "thinking" | "celebrating" | "encouraging" | "break" | "strict";

/** One place that turns engine states into art. No second state machine. */
export const STATE_POSE: Record<BuddyState, Pose> = {
  idle: "idle", ready: "idle", studying: "idle", deep_focus: "idle", away: "idle",
  curious_check: "idle", // means "no input for a while"; a thinking face would read as "the app is working"
  celebrate: "celebrating",
  gentle_nudge: "encouraging", welcome_back: "encouraging",
  tired_check: "break", break_time: "break", sleepy: "break", rest: "break",
};

export interface PoseMoment {
  state: BuddyState;
  talking?: boolean; // a reply is being read aloud or written
  busy?: boolean; // the AI is generating or checking
  answer?: "correct" | "wrong" | null;
  reminder?: ReminderType | null; // the camera noticed that the student left, looked away or may be tired
}

/** A reminder is meant to be noticed; after it, what the app is doing beats what the student is doing. First match wins. */
export function poseFor({ state, talking, busy, answer, reminder }: PoseMoment): Pose {
  if (reminder) return reminder === "drowsiness" ? "break" : "strict";
  if (busy) return "thinking";
  if (talking) return "explaining";
  if (state === "tired_check" || state === "break_time") return "break";
  if (answer) return answer === "correct" ? "celebrating" : "encouraging";
  return STATE_POSE[state];
}
