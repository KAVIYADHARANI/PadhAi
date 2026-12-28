import { describe, expect, it } from "vitest";
import type { BuddyState } from "../buddy/types";
import { poseFor, STATE_POSE } from "../components/tutor/pose";

describe("poseFor: first match wins", () => {
  it("1. busy shows thinking", () => {
    expect(poseFor({ state: "studying", busy: true })).toBe("thinking");
  });
  it("2. talking shows explaining", () => {
    expect(poseFor({ state: "studying", talking: true })).toBe("explaining");
  });
  it.each(["tired_check", "break_time"] as BuddyState[])("3. %s shows break", (state) => {
    expect(poseFor({ state })).toBe("break");
  });
  it("4. an answer celebrates or encourages", () => {
    expect(poseFor({ state: "studying", answer: "correct" })).toBe("celebrating");
    expect(poseFor({ state: "studying", answer: "wrong" })).toBe("encouraging");
  });
  it("5. otherwise the state mapping", () => {
    (Object.keys(STATE_POSE) as BuddyState[]).forEach((state) => expect(poseFor({ state })).toBe(STATE_POSE[state]));
    expect(STATE_POSE.curious_check).toBe("idle");
  });

  it.each(["left_frame", "look_away"] as const)("a %s reminder shows the strict pose over everything else", (reminder) => {
    expect(poseFor({ state: "studying", reminder })).toBe("strict");
    expect(poseFor({ state: "celebrate", reminder, busy: true, talking: true, answer: "correct" })).toBe("strict");
  });
  it("a tired reminder shows the kind break pose, never the strict one", () => {
    expect(poseFor({ state: "studying", reminder: "drowsiness", talking: true })).toBe("break");
  });

  it("busy beats talking, a break and an answer", () => {
    expect(poseFor({ state: "break_time", busy: true, talking: true, answer: "wrong" })).toBe("thinking");
  });
  it("talking beats a break and an answer", () => {
    expect(poseFor({ state: "tired_check", talking: true, answer: "correct" })).toBe("explaining");
  });
  it("a break beats an answer", () => {
    expect(poseFor({ state: "break_time", answer: "correct" })).toBe("break");
    expect(poseFor({ state: "tired_check", answer: "wrong" })).toBe("break");
  });
  it("an answer beats the state mapping", () => {
    expect(poseFor({ state: "celebrate", answer: "wrong" })).toBe("encouraging");
    expect(poseFor({ state: "sleepy", answer: "correct" })).toBe("celebrating");
  });
});
