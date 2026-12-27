import { useEffect, useState } from "react";
import { ActiveReminder, reminderManager } from "../buddy/reminderManager";

/** What the camera noticed and the tutor is saying about it, or null. */
export function useActiveReminder(): ActiveReminder | null {
  const [reminder, setReminder] = useState<ActiveReminder | null>(reminderManager.getActiveReminder());
  useEffect(() => reminderManager.subscribe(setReminder), []);
  return reminder;
}
