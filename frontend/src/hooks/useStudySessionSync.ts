/**
 * Persists the study session lifecycle for a course:
 *  - starts one `study_sessions` row (after a short delay, so React StrictMode's
 *    mount/unmount/mount in development does not create empty rows),
 *  - PATCHes measured aggregates when a pomodoro completes and every few minutes,
 *  - ends the session (ended=true) on unmount and, best-effort, when the page is hidden/closed.
 *
 * Only measured numbers are sent: focus_avg is omitted until the engine has focus samples,
 * and drowsy_minutes only when the camera monitor was in use or drowsiness was observed.
 */

import { useEffect, useRef, useState } from "react";
import { BuddyEngineSnapshot } from "../buddy/types";
import { api, StudySessionUpdateRequest } from "../services/api";

export interface StudySessionSyncOptions {
  startDelayMs?: number;
  periodicSyncMs?: number;
}

export function buildSessionUpdate(
  snapshot: Pick<
    BuddyEngineSnapshot,
    "pomodoro_completed_count" | "focus_avg" | "focus_samples" | "drowsy_minutes" | "study_mode"
  >,
  ended = false
): StudySessionUpdateRequest {
  const payload: StudySessionUpdateRequest = { pomodoros: snapshot.pomodoro_completed_count };
  if (snapshot.focus_avg !== null && snapshot.focus_samples > 0) {
    payload.focus_avg = snapshot.focus_avg;
  }
  if (snapshot.study_mode !== "camera_off" || snapshot.drowsy_minutes > 0) {
    payload.drowsy_minutes = snapshot.drowsy_minutes;
  }
  if (ended) payload.ended = true;
  return payload;
}

export function useStudySessionSync(
  courseId: number,
  snapshot: BuddyEngineSnapshot,
  { startDelayMs = 1500, periodicSyncMs = 5 * 60 * 1000 }: StudySessionSyncOptions = {}
): number | null {
  const sessionIdRef = useRef<number | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  // Start on mount (delayed), end on unmount.
  useEffect(() => {
    let cancelled = false;
    sessionIdRef.current = null;
    setSessionId(null);

    const startTimer = setTimeout(() => {
      api
        .startStudySession(courseId)
        .then((session) => {
          if (!cancelled && session?.id) {
            sessionIdRef.current = session.id;
            setSessionId(session.id);
          }
        })
        .catch(() => {});
    }, startDelayMs);

    const endSession = (keepalive: boolean) => {
      const id = sessionIdRef.current;
      if (id === null) return;
      sessionIdRef.current = null;
      api
        .updateStudySession(id, buildSessionUpdate(snapshotRef.current, true), { keepalive })
        .catch(() => {});
    };

    const handlePageHide = () => endSession(true);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      window.removeEventListener("pagehide", handlePageHide);
      endSession(false);
    };
  }, [courseId, startDelayMs]);

  // Persist aggregates whenever a pomodoro completes.
  useEffect(() => {
    const id = sessionIdRef.current;
    if (id === null || snapshot.pomodoro_completed_count === 0) return;
    api.updateStudySession(id, buildSessionUpdate(snapshotRef.current)).catch(() => {});
  }, [snapshot.pomodoro_completed_count]);

  // Periodic sync so a crash or closed laptop loses at most a few minutes.
  useEffect(() => {
    const interval = setInterval(() => {
      const id = sessionIdRef.current;
      if (id !== null) {
        api.updateStudySession(id, buildSessionUpdate(snapshotRef.current)).catch(() => {});
      }
    }, periodicSyncMs);
    return () => clearInterval(interval);
  }, [periodicSyncMs]);

  return sessionId;
}
