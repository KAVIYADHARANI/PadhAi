import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MASCOT_NAME } from "../brand";
import { ChatView } from "../components/ChatView";
import { api } from "../services/api";
import { Course } from "../types";

vi.mock("../services/api", () => ({
  api: {
    getChatHistory: vi.fn(),
    streamChatMessage: vi.fn(),
    clearChatHistory: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const course: Course = {
  id: 1,
  user_id: 10,
  name: "Bio",
  goal_days: 14,
  hours_per_day: 1,
  level: "beginner",
  created_at: new Date().toISOString(),
};

async function ask(text: string) {
  const input = await screen.findByPlaceholderText(new RegExp(`Ask ${MASCOT_NAME}`, "i"));
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /ask/i }));
}

describe("ChatView write actions (I7)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.getChatHistory).mockResolvedValue({ course_id: 1, thread_id: 1, messages: [] });
  });

  it("confirm chip sends intent=confirm with the pending action, then links to the result tab", async () => {
    const onNavigate = vi.fn();
    vi.mocked(api.streamChatMessage)
      .mockImplementationOnce(async (_c, _p, cb) => {
        cb.onAgent?.("quiz_gen");
        cb.onChip?.({
          confirmation_chip: "Generate a practice quiz on genetics?",
          pending_action: { agent: "quiz_gen", topic_hint: "genetics" },
        });
        cb.onToken?.("Before I proceed: Generate a practice quiz on genetics?");
        cb.onDone?.();
      })
      .mockImplementationOnce(async (_c, _p, cb) => {
        cb.onToken?.("Done! 5 practice questions on Genetics are ready.");
        cb.onActionResult?.({ agent: "quiz_gen", tab: "quiz", topic_id: 7, topic_name: "Genetics", count: 5 });
        cb.onDone?.();
      });

    render(<ChatView course={course} onNavigate={onNavigate} />);
    await ask("/quiz genetics");

    // Wait until the reply is committed (stream finished, chip enabled) before confirming.
    const chip = await waitFor(() => {
      const buttons = screen.getAllByRole("button", { name: /Generate a practice quiz on genetics\?/ });
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).not.toBeDisabled();
      return buttons[0];
    });
    fireEvent.click(chip);

    await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalledTimes(2));
    const confirmPayload = vi.mocked(api.streamChatMessage).mock.calls[1][1];
    expect(confirmPayload).toMatchObject({
      intent: "confirm",
      action: { agent: "quiz_gen", topic_hint: "genetics" },
    });

    const link = await screen.findByRole("button", { name: /Open Practice Quiz/ });
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledWith("quiz", { topicId: 7 });
  });

  it("follow-up chips navigate to their tab instead of sending a message", async () => {
    const onNavigate = vi.fn();
    vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb) => {
      cb.onChip?.({ follow_up_chip: "Review flashcards for this?", follow_up_agent: "flashcards" });
      cb.onToken?.("Here is an explanation.");
      cb.onDone?.();
    });

    render(<ChatView course={course} onNavigate={onNavigate} />);
    await ask("explain osmosis and make flashcards");

    fireEvent.click(await screen.findByRole("button", { name: /Review flashcards for this\?/ }));
    expect(onNavigate).toHaveBeenCalledWith("flashcards");
    expect(api.streamChatMessage).toHaveBeenCalledTimes(1);
  });

  it("formats the reply and leaves the written source list to the source buttons", async () => {
    vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb) => {
      cb.onToken?.("**Key points**\n- Water moves [doc p.1]\n\n**Sources:**\n- [doc p.1] `notes.pdf`");
      cb.onDone?.();
    });
    render(<ChatView course={course} />);
    await ask("explain osmosis");
    expect((await screen.findByText("Key points")).tagName).toBe("STRONG");
    await waitFor(() => expect(screen.queryByText("notes.pdf")).not.toBeInTheDocument());
    expect(screen.getByText("Water moves")).toBeInTheDocument();
  });

  it("shows the error and does not resend a message that failed", async () => {
    vi.mocked(api.streamChatMessage).mockRejectedValueOnce(new Error("connection lost"));
    render(<ChatView course={course} />);
    await ask("explain osmosis");
    expect(await screen.findByText(/Could not reach tutor service/)).toBeInTheDocument();
    expect(api.streamChatMessage).toHaveBeenCalledTimes(1);
  });
});
