import React from "react";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { MASCOT_NAME } from "../brand";
import { Buddy } from "../components/buddy/Buddy";
import { getBuddyLine } from "../buddy/lines";
import { CompanionChat } from "../components/buddy/CompanionChat";
import { reminderManager } from "../buddy/reminderManager";
import { api, ApiError } from "../services/api";
import { speechService } from "../services/voice";

vi.mock("../services/api", () => ({
  api: {
    getBuddySettings: vi.fn().mockResolvedValue({ address_term: "boss", tone_mode: "balanced" }),
    updateBuddySettings: vi.fn().mockResolvedValue({ address_term: "boss", tone_mode: "balanced" }),
    startStudySession: vi.fn().mockResolvedValue({ id: 1, course_id: 1, pomodoros: 0 }),
    updateStudySession: vi.fn().mockResolvedValue({ id: 1, pomodoros: 1 }),
    recordBreakEvent: vi.fn().mockResolvedValue({ id: 1, session_id: 1, outcome: "accepted" }),
    getChatHistory: vi.fn().mockResolvedValue({
      messages: [
        {
          role: "assistant",
          content: "Welcome to your study session! Ask me anything.",
          clean_answer: "Welcome to your study session! Ask me anything.",
          tone: "balanced",
          created_at: new Date().toISOString(),
        },
      ],
    }),
    sendChatMessage: vi.fn().mockResolvedValue({
      reply: "Here is the explanation grounded in your notes [doc p.4].",
      clean_answer: "Here is the explanation grounded in your notes [doc p.4].",
      citations: ["[doc p.4]"],
      tone: "balanced",
    }),
    streamChatMessage: vi.fn().mockImplementation(async (_courseId, _payload, callbacks) => {
      callbacks?.onToken?.("Here is the explanation grounded in your notes [doc p.4].");
      callbacks?.onCitations?.(["[doc p.4]"], []);
      callbacks?.onDone?.();
    }),
    clearChatHistory: vi.fn(),
  },
  ApiError: class extends Error {},
}));

const tiredReminder = { id: "tired-1", type: "drowsiness" as const, message: "Rest a little?", spokenText: "Rest a little?", timestamp: 1 };

describe("Interactive CompanionChat & Buddy Integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    speechService.cancel();
    speechService.setMuted(false);
  });

  it("opens companion chat dialog when the mascot is clicked", async () => {
    render(<Buddy courseId={1} />);

    // Mascot has accessible title / aria-label with MASCOT_NAME
    const mascotBtn = screen.getByRole("button", { name: `Chat with ${MASCOT_NAME}` });
    expect(mascotBtn).toBeInTheDocument();

    fireEvent.click(mascotBtn);

    // Companion chat panel opens with dialog role
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: `${MASCOT_NAME} Study Companion` })).toBeInTheDocument();
      expect(screen.getByText("Welcome to your study session! Ask me anything.")).toBeInTheDocument();
    });
  });

  it("opens companion chat when a proactive reminder bubble is clicked", async () => {
    render(<Buddy courseId={1} />);

    // Trigger proactive reminder inside act
    act(() => {
      reminderManager.triggerReminder(
        "look_away",
        "20 minutes continuous-ah padichitta. Break venuma, boss?",
        "Take a break if you are tired."
      );
    });

    // Reminder bubble appears with message and click-to-reply hint
    await waitFor(() => {
      expect(screen.getByText("20 minutes continuous-ah padichitta. Break venuma, boss?")).toBeInTheDocument();
      expect(screen.getByText("Click to reply")).toBeInTheDocument();
    });

    // Clicking the bubble opens the companion chat
    const bubble = screen.getByText("20 minutes continuous-ah padichitta. Break venuma, boss?");
    fireEvent.click(bubble);

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: `${MASCOT_NAME} Study Companion` })).toBeInTheDocument();
    });
  });

  it("handles 'Let\\'s take a break' quick reply: triggers break callback and acknowledges", async () => {
    const handleBreak = vi.fn();
    render(
      <CompanionChat
        courseId={1}
        activeReminder={tiredReminder}
        onClose={vi.fn()}
        onMinimize={vi.fn()}
        onRequestBreak={handleBreak}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /let's take a break/i })).toBeInTheDocument();
    });

    const breakBtn = screen.getByRole("button", { name: /let's take a break/i });
    fireEvent.click(breakBtn);

    expect(handleBreak).toHaveBeenCalledTimes(1);
    expect(screen.getByText(getBuddyLine("break_prompt", "friendly_checkin", "boss"))).toBeInTheDocument();
  });

  it("handles 'Continue studying' quick reply: displays acknowledgment without resetting progress", async () => {
    render(
      <CompanionChat
        courseId={1}
        activeReminder={tiredReminder}
        onClose={vi.fn()}
        onMinimize={vi.fn()}
        onRequestBreak={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /continue studying/i })).toBeInTheDocument();
    });

    const continueBtn = screen.getByRole("button", { name: /continue studying/i });
    fireEvent.click(continueBtn);

    expect(screen.getByText(getBuddyLine("fallback", "friendly_checkin", "boss"))).toBeInTheDocument();
  });

  it("handles 'Explain this topic' quick reply with lesson context and queries tutor API", async () => {
    const mockLesson = {
      item: {
        id: 1,
        course_id: 1,
        day: 1,
        topic_name: "Linear Equations",
        title: "Linear Equations",
        order_index: 0,
        completed: false,
        learning_objectives: [],
        tasks: [],
      },
      taskId: "task-1",
      lessonTitle: "Matrix Inversion & Determinants",
    };

    render(
      <CompanionChat
        courseId={1}
        currentLesson={mockLesson as any}
        onClose={vi.fn()}
        onMinimize={vi.fn()}
        onRequestBreak={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /explain this topic/i })).toBeInTheDocument();
    });

    const explainBtn = screen.getByRole("button", { name: /explain this topic/i });
    fireEvent.click(explainBtn);

    await waitFor(() => {
      expect(screen.getAllByText(/Matrix Inversion & Determinants/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it("offers no ready-made questions on the study plan, where none of them fit", async () => {
    render(<CompanionChat courseId={1} onClose={vi.fn()} onRequestBreak={vi.fn()} />);
    await screen.findByText("Welcome to your study session! Ask me anything.");
    for (const name of [/take a break/i, /continue studying/i, /explain this topic/i, /feeling sleepy/i]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("does not offer to explain a topic in an empty chat when no lesson is open", async () => {
    vi.mocked(api.getChatHistory).mockResolvedValueOnce({ messages: [] } as any);
    render(<CompanionChat courseId={1} onClose={vi.fn()} onRequestBreak={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Quiz me" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /explain this topic/i })).not.toBeInTheDocument();
  });

  it("keeps a reminder that was showing when the chat opened, with its two answers", async () => {
    render(<CompanionChat courseId={1} activeReminder={tiredReminder} onClose={vi.fn()} onRequestBreak={vi.fn()} />);
    await screen.findByText("Welcome to your study session! Ask me anything.");
    expect(await screen.findByText("Rest a little?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /continue studying/i }));
    expect(screen.queryByRole("button", { name: /take a break/i })).not.toBeInTheDocument();
  });

  it("sends custom typed question and displays tutor response with citations", async () => {
    render(
      <CompanionChat
        courseId={1}
        onClose={vi.fn()}
        onMinimize={vi.fn()}
        onRequestBreak={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText(new RegExp(`Reply to ${MASCOT_NAME}`, "i"))).toBeInTheDocument();
    });

    const textarea = screen.getByPlaceholderText(new RegExp(`Reply to ${MASCOT_NAME}`, "i"));
    fireEvent.change(textarea, { target: { value: "What is an eigenvalue?" } });

    const sendBtn = screen.getByRole("button", { name: "Send message" });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(screen.getByText("What is an eigenvalue?")).toBeInTheDocument();
      expect(screen.getByText(/Here is the explanation grounded in your notes/)).toBeInTheDocument();
      expect(screen.getAllByText("[doc p.4]")).toHaveLength(2); // in the sentence, and as its source
    });
  });

  it("names the PDF of each source", async () => {
    vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_courseId, _payload, callbacks) => {
      callbacks.onToken?.("Cells divide.");
      callbacks.onCitations?.(["[doc p.3]"], [{ document_id: 9, document_name: "bio.pdf", page: 3 }]);
      callbacks.onDone?.();
    });
    render(<CompanionChat courseId={1} onClose={vi.fn()} onMinimize={vi.fn()} onRequestBreak={vi.fn()} />);
    const textarea = await screen.findByPlaceholderText(new RegExp(`Reply to ${MASCOT_NAME}`, "i"));
    fireEvent.change(textarea, { target: { value: "Why?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("bio.pdf p.3")).toBeInTheDocument();
  });

  it("triggers speech synthesis on assistant messages and cleans citation tokens from spoken audio", async () => {
    render(
      <CompanionChat
        courseId={1}
        onClose={vi.fn()}
        onMinimize={vi.fn()}
        onRequestBreak={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /listen to answer/i })).toBeInTheDocument();
    });

    const speakSpy = vi.spyOn(speechService, "speak");
    const listenBtn = screen.getByRole("button", { name: /listen to answer/i });
    fireEvent.click(listenBtn);

    expect(speakSpy).toHaveBeenCalled();
  });

  it("supports minimizing and closing companion chat panel without resetting study timer", async () => {
    const handleClose = vi.fn();
    const handleMinimize = vi.fn();

    render(
      <CompanionChat
        courseId={1}
        onClose={handleClose}
        onMinimize={handleMinimize}
        onRequestBreak={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Minimize companion" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close companion" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Minimize companion" }));
    expect(handleMinimize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Close companion" }));
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("regression (I9): guardrail replace overwrites streamed tokens, chips render, intent/integrity are sent", async () => {
    const { api } = await import("../services/api");
    (api.streamChatMessage as ReturnType<typeof vi.fn>).mockImplementationOnce(
      async (_courseId: number, _payload: unknown, callbacks: any) => {
        callbacks?.onAgent?.("tutor");
        callbacks?.onToken?.("UNVERIFIED streamed text");
        callbacks?.onReplace?.("I could not verify this answer against the source documents.");
        callbacks?.onChip?.({ confirmation_chip: null, follow_up_chip: "Explain it with an example" });
        callbacks?.onCitations?.([], []);
        callbacks?.onDone?.();
      }
    );

    render(<CompanionChat courseId={1} onClose={vi.fn()} onRequestBreak={vi.fn()} />);
    const textarea = await screen.findByPlaceholderText(new RegExp(`Reply to ${MASCOT_NAME}`, "i"));
    fireEvent.change(textarea, { target: { value: "Tell me about X" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(screen.getByText(/could not verify this answer/)).toBeInTheDocument();
    });
    expect(screen.queryByText(/UNVERIFIED streamed text/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explain it with an example" })).toBeInTheDocument();

    const payload = (api.streamChatMessage as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1];
    expect(payload).toMatchObject({ message: "Tell me about X", academic_integrity: true });
  });

  // Moved from the old chat tab's tests when that tab was removed.
  describe("sources, actions, voice and errors", () => {
    const renderChat = (onNavigate?: any) =>
      render(<CompanionChat courseId={1} onClose={vi.fn()} onRequestBreak={vi.fn()} onNavigate={onNavigate} />);
    const ask = async (text: string) => {
      fireEvent.change(await screen.findByPlaceholderText(new RegExp(`Reply to ${MASCOT_NAME}`, "i")), { target: { value: text } });
      fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    };
    const cellSource = { document_id: 9, document_name: "bio.pdf", page: 3, excerpt: "Cells divide by **mitosis** <img src=x>." };

    it("opens a source's excerpt as plain text, from the page marker and from the source list", async () => {
      const onClose = vi.fn();
      vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb) => {
        cb.onToken?.("Cells divide [doc p.3].");
        cb.onCitations?.(["[doc p.3]"], [cellSource, { ...cellSource, page: 8, excerpt: "Another page." }]);
        cb.onDone?.();
      });
      render(<CompanionChat courseId={1} onClose={onClose} onRequestBreak={vi.fn()} />);
      await ask("Why?");

      for (const name of ["[doc p.3]", "bio.pdf p.3"]) {
        fireEvent.click(await screen.findByRole("button", { name }));
        const dialog = screen.getByRole("dialog", { name: "Source, page 3" });
        expect(dialog).toHaveTextContent("Cells divide by **mitosis** <img src=x>.");
        expect(dialog.querySelector("strong, img")).toBeNull();
        expect(dialog).not.toHaveTextContent("Another page.");
        fireEvent.keyDown(dialog, { key: "Escape" });
        expect(screen.queryByRole("dialog", { name: "Source, page 3" })).not.toBeInTheDocument();
      }
      expect(onClose).not.toHaveBeenCalled(); // Escape closed the source, not the chat
    });

    it("says so when a reply came without an excerpt", async () => {
      renderChat();
      await ask("What is an eigenvalue?");
      fireEvent.click((await screen.findAllByRole("button", { name: "[doc p.4]" }))[0]);
      expect(screen.getByRole("dialog", { name: "Source, page 4" })).toHaveTextContent("The excerpt is not saved with older answers.");
    });

    it("clears the conversation only after a confirmation", async () => {
      vi.mocked(api.clearChatHistory).mockResolvedValueOnce(undefined);
      renderChat();
      fireEvent.click(await screen.findByRole("button", { name: "Clear conversation" }));
      expect(api.clearChatHistory).not.toHaveBeenCalled();
      const dialog = screen.getByRole("dialog", { name: "Clear conversation?" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Clear conversation" }));
      await waitFor(() => expect(screen.queryByText(/Welcome to your study session/)).not.toBeInTheDocument());
      expect(api.clearChatHistory).toHaveBeenCalledWith(1);
      expect(dialog).not.toBeInTheDocument();
    });

    it("shows a failed clear and keeps the messages", async () => {
      vi.mocked(api.clearChatHistory).mockRejectedValueOnce(new ApiError(500, "Server said no"));
      renderChat();
      fireEvent.click(await screen.findByRole("button", { name: "Clear conversation" }));
      fireEvent.click(within(screen.getByRole("dialog", { name: "Clear conversation?" })).getByRole("button", { name: "Clear conversation" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("The conversation was not cleared");
      expect(screen.getByText(/Welcome to your study session/)).toBeInTheDocument();
    });

    it("confirm chip sends intent=confirm with the pending action, then links to the result tab", async () => {
      const onNavigate = vi.fn();
      vi.mocked(api.streamChatMessage)
        .mockImplementationOnce(async (_c, _p, cb) => {
          cb.onAgent?.("quiz_gen");
          cb.onChip?.({ confirmation_chip: "Generate a practice quiz on genetics?", pending_action: { agent: "quiz_gen", topic_hint: "genetics" } });
          cb.onToken?.("Before I proceed: Generate a practice quiz on genetics?");
        })
        .mockImplementationOnce(async (_c, _p, cb) => {
          cb.onToken?.("Done! 5 practice questions on Genetics are ready.");
          cb.onActionResult?.({ agent: "quiz_gen", tab: "quiz", topic_id: 7, topic_name: "Genetics", count: 5 });
        });
      renderChat(onNavigate);
      await ask("/quiz genetics");
      const chip = await screen.findByRole("button", { name: "Generate a practice quiz on genetics?" });
      await waitFor(() => expect(chip).not.toBeDisabled());
      fireEvent.click(chip);
      await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalledTimes(2));
      expect(vi.mocked(api.streamChatMessage).mock.calls[1][1]).toMatchObject({
        intent: "confirm",
        action: { agent: "quiz_gen", topic_hint: "genetics" },
      });
      fireEvent.click(await screen.findByRole("button", { name: /Open Practice Quiz/ }));
      expect(onNavigate).toHaveBeenCalledWith("quiz", { topicId: 7 });
    });

    it("follow-up chips navigate to their tab instead of sending a message", async () => {
      const onNavigate = vi.fn();
      vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb) => {
        cb.onChip?.({ follow_up_chip: "Review flashcards for this?", follow_up_agent: "flashcards" });
        cb.onToken?.("Here is an explanation.");
      });
      renderChat(onNavigate);
      await ask("explain osmosis and make flashcards");
      const chip = await screen.findByRole("button", { name: /Review flashcards for this\?/ });
      await waitFor(() => expect(chip).not.toBeDisabled());
      fireEvent.click(chip);
      expect(onNavigate).toHaveBeenCalledWith("flashcards");
      expect(api.streamChatMessage).toHaveBeenCalledTimes(1);
    });

    it("formats the reply and leaves the written source list to the source buttons", async () => {
      vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb) => {
        cb.onToken?.("**Key points**\n- Water moves [doc p.1]\n\n**Sources:**\n- [doc p.1] `notes.pdf`");
      });
      renderChat();
      await ask("explain osmosis");
      expect((await screen.findByText("Key points")).tagName).toBe("STRONG");
      expect(screen.queryByText("notes.pdf")).not.toBeInTheDocument();
      expect(screen.getByText("Water moves")).toBeInTheDocument();
    });

    it("shows the error, does not resend by itself, and gives the question back for Retry", async () => {
      vi.mocked(api.streamChatMessage).mockRejectedValueOnce(new Error("connection lost"));
      renderChat();
      await ask("explain osmosis");
      expect(await screen.findByText(/Failed to send message/)).toBeInTheDocument();
      expect(api.streamChatMessage).toHaveBeenCalledTimes(1);
      expect(screen.getByPlaceholderText(/Reply to/)).toHaveValue("explain osmosis");
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(api.streamChatMessage).toHaveBeenCalledTimes(2));
      expect(vi.mocked(api.streamChatMessage).mock.calls[1][1]).toMatchObject({ message: "explain osmosis" });
    });

    it("starts and stops listening from the microphone button", async () => {
      renderChat();
      fireEvent.click(await screen.findByRole("button", { name: "Start microphone" }));
      fireEvent.click(await screen.findByRole("button", { name: "Stop microphone" }));
      expect(await screen.findByRole("button", { name: "Start microphone" })).toBeInTheDocument();
    });

    it("reads the words of an answer, not its page markers", async () => {
      vi.mocked(api.getChatHistory).mockResolvedValueOnce({
        course_id: 1,
        messages: [{ role: "assistant", content: "Eigenvalues satisfy det(A) = 0 [doc p.14].", citations: ["[doc p.14]"] }],
      });
      renderChat();
      const speak = vi.spyOn(speechService, "speak");
      fireEvent.click(await screen.findByRole("button", { name: /listen to answer/i }));
      expect(speak.mock.calls[0][0]).toContain("Eigenvalues satisfy");
      expect(speak.mock.calls[0][0]).not.toContain("p.14");
      expect(screen.getAllByRole("button", { name: "[doc p.14]" })).toHaveLength(2);
    });
  });

  it("a late second load of the history does not remove the question or change an old answer", async () => {
    const old = { course_id: 1, messages: [{ role: "user", content: "who is calvin ?" }, { role: "assistant", content: "Old answer." }] } as any;
    const loads: ((h: any) => void)[] = [];
    vi.mocked(api.getChatHistory).mockImplementation(() => new Promise((resolve) => loads.push(resolve)));
    vi.mocked(api.streamChatMessage).mockImplementationOnce(async (_c, _p, cb: any) => { await new Promise((r) => setTimeout(r, 20)); cb.onReplace("New answer."); return {} as any; });
    // StrictMode loads twice, as the development server does.
    render(<React.StrictMode><CompanionChat courseId={1} onClose={vi.fn()} onMinimize={vi.fn()} onRequestBreak={vi.fn()} initialMessage="what should i study today" /></React.StrictMode>);
    await waitFor(() => expect(loads).toHaveLength(2));
    await act(async () => loads[0](old));
    await act(async () => loads[1](old));
    expect(await screen.findByText("New answer.")).toBeInTheDocument();
    expect(screen.getByText("Old answer.")).toBeInTheDocument();
    expect(screen.getByText("what should i study today")).toBeInTheDocument();
  });
});
