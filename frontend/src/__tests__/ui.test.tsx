import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Dialog, ErrorNote, OfflineBanner } from "../components/ui";

describe("Dialog", () => {
  const open = (onClose = vi.fn()) =>
    render(<Dialog label="New course" onClose={onClose}><button>First</button><button>Last</button></Dialog>);

  it("is a named modal dialog, takes focus and closes on Escape", () => {
    const onClose = vi.fn();
    open(onClose);
    expect(screen.getByRole("dialog", { name: "New course" })).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps Tab inside", () => {
    open();
    screen.getByRole("button", { name: "Last" }).focus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
  });

  it("gives focus back to what opened it", () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const view = open();
    view.unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });
});

describe("ErrorNote", () => {
  it("shows the real message and retries", () => {
    const retry = vi.fn();
    render(<ErrorNote message="Server said no" onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Server said no");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("OfflineBanner", () => {
  it("appears when the browser goes offline and leaves when it returns", () => {
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(screen.getByRole("status")).toHaveTextContent("offline");
    act(() => void window.dispatchEvent(new Event("online")));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
