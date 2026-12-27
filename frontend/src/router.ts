/** URLs for screens, on the hash so no server setup and no router package is needed. */
import { useEffect, useState } from "react";
import type { CourseTab } from "./types";

export type Route =
  | { name: "dashboard" }
  | { name: "privacy" }
  | { name: "course"; courseId: number; tab: CourseTab }
  | { name: "lesson"; courseId: number; itemId: number; taskId: string };

const TABS: readonly string[] = ["materials", "roadmap", "chat", "quiz", "flashcards", "progress"];

export function parseHash(hash: string): Route {
  const [head, id, section, itemId, taskId] = hash.replace(/^#\/?/, "").split("/");
  if (head === "privacy") return { name: "privacy" };
  const courseId = Number(id);
  if (head !== "course" || !Number.isInteger(courseId) || courseId <= 0) return { name: "dashboard" };
  if (section === "lesson" && Number.isInteger(Number(itemId)) && taskId) {
    return { name: "lesson", courseId, itemId: Number(itemId), taskId: decodeURIComponent(taskId) };
  }
  return { name: "course", courseId, tab: (TABS.includes(section) ? section : "roadmap") as CourseTab };
}

export function toHash(route: Route): string {
  switch (route.name) {
    case "dashboard": return "#/";
    case "privacy": return "#/privacy";
    case "course": return `#/course/${route.courseId}/${route.tab}`;
    case "lesson": return `#/course/${route.courseId}/lesson/${route.itemId}/${encodeURIComponent(route.taskId)}`;
  }
}

export const navigate = (route: Route) => {
  window.location.hash = toHash(route);
};

export function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      document.documentElement.scrollTop = 0;
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return parseHash(hash);
}
