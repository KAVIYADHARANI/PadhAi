import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { parseHash, Route, toHash } from "../router";

const auth = vi.hoisted(() => ({ user: null as null | { email: string } }));
vi.mock("../contexts/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ user: auth.user, loading: false, logout: vi.fn() }),
}));
vi.mock("../pages/LoginPage", () => ({ LoginPage: () => <p>login screen</p> }));
vi.mock("../pages/DashboardPage", () => ({ DashboardPage: () => <p>dashboard screen</p> }));
vi.mock("../pages/PrivacyPage", () => ({ PrivacyPage: () => <p>privacy screen</p> }));
vi.mock("../pages/CoursePage", () => ({ CoursePage: ({ course, route }: any) => <p>{course.name} {route.name} {route.tab}</p> }));
vi.mock("../components/Navbar", () => ({ Navbar: () => null }));
vi.mock("../components/buddy/ScreenNotificationBanner", () => ({ ScreenNotificationBanner: () => null }));
vi.mock("../services/api", () => ({
  api: { getCourses: vi.fn().mockResolvedValue([{ id: 7, name: "Physics" }]) },
  ApiError: class extends Error {},
}));

const go = (hash: string) => act(() => {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent("hashchange"));
});

describe("routes", () => {
  it("round-trips every screen and falls back to the dashboard", () => {
    const all: Route[] = [
      { name: "dashboard" }, { name: "privacy" },
      { name: "course", courseId: 7, tab: "quiz" },
      { name: "lesson", courseId: 7, itemId: 3, taskId: "d1/t 1" },
    ];
    all.forEach((r) => expect(parseHash(toHash(r))).toEqual(r));
    expect(parseHash("#/course/abc")).toEqual({ name: "dashboard" });
    expect(parseHash("#/course/7/nonsense")).toEqual({ name: "course", courseId: 7, tab: "roadmap" });
  });
});

describe("App routing", () => {
  beforeEach(() => {
    auth.user = { email: "a@b.c" };
    window.location.hash = "";
  });

  it("opens a direct link to a course", async () => {
    window.location.hash = "#/course/7/quiz";
    render(<App />);
    expect(await screen.findByText("Physics course quiz")).toBeInTheDocument();
  });

  it("follows the address when it changes, as Back does", async () => {
    render(<App />);
    expect(screen.getByText("dashboard screen")).toBeInTheDocument();
    go("#/privacy");
    expect(await screen.findByText("privacy screen")).toBeInTheDocument();
    go("#/");
    await waitFor(() => expect(screen.getByText("dashboard screen")).toBeInTheDocument());
  });

  it("still sends a signed-out visitor to sign in, whatever the link says", () => {
    auth.user = null;
    window.location.hash = "#/course/7/quiz";
    render(<App />);
    expect(screen.getByText("login screen")).toBeInTheDocument();
  });

  it("says when a linked course does not exist", async () => {
    window.location.hash = "#/course/99";
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Course not found");
  });
});
