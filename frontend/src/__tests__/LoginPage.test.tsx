import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "../pages/LoginPage";

vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({}) }));
vi.mock("../components/ThemeToggle", () => ({ ThemeToggle: () => null }));

describe("LoginPage demo sign-in", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["", 0],
    ["localhost:9099", 1],
  ])("with emulator host '%s' shows %i demo button(s)", (host, count) => {
    vi.stubEnv("VITE_FIREBASE_AUTH_EMULATOR_HOST", host);
    render(<LoginPage />);
    expect(screen.queryAllByText(/Quick Demo Sign-In/)).toHaveLength(count);
  });
});
