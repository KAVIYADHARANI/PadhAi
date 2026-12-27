import React from "react";
import { MASCOT_NAME } from "../../brand";
import { Pose, poseFor, PoseMoment } from "./pose";
import idle from "../../assets/tutor/idle.webp";
import explaining from "../../assets/tutor/explaining.webp";
import thinking from "../../assets/tutor/thinking.webp";
import celebrating from "../../assets/tutor/celebrating.webp";
import encouraging from "../../assets/tutor/encouraging.webp";
import breakPose from "../../assets/tutor/break.webp";

/** The one manifest: better art goes in by replacing the files. */
export const POSES: Record<Pose, string> = { idle, explaining, thinking, celebrating, encouraging, break: breakPose };

const SAYS: Record<Pose, string> = {
  idle: "waiting with you", explaining: "explaining", thinking: "thinking",
  celebrating: "celebrating", encouraging: "encouraging you", break: "suggesting a break",
};

export interface TutorProps extends Omit<PoseMoment, "talking" | "state"> {
  state?: PoseMoment["state"];
  isTalking?: boolean;
  /** stage: fills the parent's height, standing on its bottom edge. */
  size?: "stage" | "medium" | "head";
  /** Say pose changes to screen readers. Turn on for one tutor per screen. */
  announce?: boolean;
  onTap?: () => void;
  title?: string;
  ariaLabel?: string;
  className?: string;
}

const BOX = {
  stage: "h-full w-full",
  medium: "h-44 w-44",
  head: "h-11 w-11",
};

export const Tutor: React.FC<TutorProps> = ({
  state = "idle", isTalking = false, busy, answer, size = "medium", announce = false,
  onTap, title, ariaLabel, className = "",
}) => {
  const pose = poseFor({ state, talking: isTalking, busy, answer });
  const breathing = pose === "idle" && state !== "deep_focus" && size !== "head";
  const art = (
    <span className={`relative block h-full w-full ${breathing ? "breathe" : ""} ${size === "head" ? "origin-top scale-[1.6]" : ""}`}>
      {/* All poses stay mounted and crossfade, so nothing shifts or flashes. */}
      {(Object.keys(POSES) as Pose[]).map((p) => (
        <img
          key={p}
          src={POSES[p]}
          alt=""
          data-pose={p}
          className={`absolute inset-0 h-full w-full object-contain object-bottom transition-opacity duration-300 ${p === pose ? "opacity-100" : "opacity-0"}`}
        />
      ))}
    </span>
  );
  // A className replaces the default size.
  const box = `relative block shrink-0 ${size === "head" ? "overflow-hidden rounded-full bg-tutor-stage" : ""} ${className || BOX[size]}`;
  return (
    <>
      {onTap ? (
        <button type="button" className={box} onClick={onTap} title={title} aria-label={ariaLabel || title || `Chat with ${MASCOT_NAME}`}>
          {art}
        </button>
      ) : (
        <span className={box} title={title} {...(ariaLabel ? { role: "img", "aria-label": ariaLabel } : { "aria-hidden": true })}>
          {art}
        </span>
      )}
      {announce && <span className="sr-only" role="status">{`${MASCOT_NAME} is ${SAYS[pose]}`}</span>}
    </>
  );
};
