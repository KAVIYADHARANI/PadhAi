import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LessonNotes, SavedNotes } from "../components/LessonNotes";
import { api, ApiError } from "../services/api";
import type { Lesson, LessonNote } from "../types";

vi.mock("../services/api", () => ({
  api: { getLessonNotes: vi.fn(), saveLessonNote: vi.fn(), deleteLessonNote: vi.fn() },
  ApiError: class ApiError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));

const lesson = {
  id: 5,
  title: "Calvin cycle",
  sources: [{ document_name: "bio.pdf", page: 4 }],
  content: {
    introduction: "Plants fix carbon.",
    prerequisites: [],
    sections: [{ id: "s1", title: "Three steps", content: "Fixation comes first.", key_concepts: ["RuBisCO"], source_citations: ["[doc p.4]"] }],
    key_terms: [{ term: "RuBP", definition: "A five-carbon sugar." }],
    worked_examples: [],
    misconceptions: [],
    summary: "Carbon becomes sugar.",
    takeaways: ["Needs ATP."],
  },
} as unknown as Lesson;

const note: LessonNote = {
  id: 9, lesson_id: 5, item_id: 2, task_id: "d1t1", title: "Calvin cycle", body: "# My words\n- Three steps", sources: [{ document_name: "bio.pdf", page: 4 }], updated_at: "2026-12-29T10:00:00Z",
};
const box = () => screen.findByRole<HTMLTextAreaElement>("textbox", { name: "My notes" });

beforeEach(() => {
  vi.resetAllMocks();
  window.alert = vi.fn();
  vi.mocked(api.getLessonNotes).mockResolvedValue([]);
  vi.mocked(api.saveLessonNote).mockImplementation(async (_c, _l, body) => ({ ...note, body }));
});

describe("Notes inside a lesson", () => {
  it("starts from the lesson's own text, so the student can change it", async () => {
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    const text = (await box()).value;
    for (const part of ["Plants fix carbon.", "## 1. Three steps", "Fixation comes first.", "RuBisCO", "Source: bio.pdf p.4", "- **RuBP**: A five-carbon sugar.", "Carbon becomes sugar.", "- Needs ATP."]) {
      expect(text).toContain(part);
    }
  });

  it("saves what the student wrote and shows it", async () => {
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    fireEvent.change(await box(), { target: { value: "## Mine\nATP first" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { name: "Mine" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(api.saveLessonNote).toHaveBeenCalledWith(1, 5, "## Mine\nATP first");
  });

  it("opens the saved note, not the lesson text, and lets the student edit it", async () => {
    vi.mocked(api.getLessonNotes).mockResolvedValue([{ ...note, id: 8, lesson_id: 4, body: "another lesson" }, note]);
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);

    expect(await screen.findByRole("heading", { name: "My words" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((await box()).value).toBe(note.body);
    fireEvent.change(await box(), { target: { value: "oops" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("heading", { name: "My words" })).toBeInTheDocument();
    expect(api.saveLessonNote).not.toHaveBeenCalled();
  });

  it("does not offer the lesson text when the saved note could not be loaded", async () => {
    vi.mocked(api.getLessonNotes).mockRejectedValueOnce(new ApiError(500, "Server down")).mockResolvedValue([note]);
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Server down");
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "My words" })).toBeInTheDocument();
  });

  it("keeps the text and says so when saving fails", async () => {
    vi.mocked(api.saveLessonNote).mockRejectedValue(new ApiError(500, "No connection"));
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    fireEvent.change(await box(), { target: { value: "long work" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: No connection");
    expect((await box()).value).toBe("long work");
  });

  it("says so when the text could not be saved on the way out", async () => {
    vi.mocked(api.saveLessonNote).mockRejectedValue(new ApiError(500, "No connection"));
    const { unmount } = render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    fireEvent.change(await box(), { target: { value: "long work" } });
    unmount();
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Your notes were not saved: No connection"));
  });

  it("does not save a blank note", async () => {
    render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    fireEvent.change(await box(), { target: { value: "  " } });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves typed text when the student leaves the lesson, and only then", async () => {
    const first = render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    await box();
    first.unmount();
    expect(api.saveLessonNote).not.toHaveBeenCalled();

    const second = render(<LessonNotes courseId={1} lesson={lesson} hidden={false} />);
    fireEvent.change(await box(), { target: { value: "half a thought" } });
    second.unmount();
    expect(api.saveLessonNote).toHaveBeenCalledWith(1, 5, "half a thought");
  });
});

describe("Saved notes of a course", () => {
  it("lists the notes and opens their lesson", async () => {
    vi.mocked(api.getLessonNotes).mockResolvedValue([note, { ...note, id: 10, lesson_id: null, item_id: null, task_id: null, title: "Old plan" }]);
    const open = vi.fn();
    render(<SavedNotes courseId={1} onOpenLesson={open} />);

    expect(await screen.findByText("Old plan")).toBeInTheDocument();
    // Only the note whose lesson still exists can open it.
    fireEvent.click(screen.getByRole("button", { name: "Open lesson", hidden: true }));
    expect(open).toHaveBeenCalledWith(2, "d1t1");
  });

  it("names the document in notes that still hold a page marker", async () => {
    vi.mocked(api.getLessonNotes).mockResolvedValue([{ ...note, body: "Calvin [doc p.4]" }]);
    render(<SavedNotes courseId={1} onOpenLesson={vi.fn()} />);
    expect(await screen.findByText("bio.pdf p.4")).toBeInTheDocument();
  });

  it("deletes a note only after the student confirms", async () => {
    vi.mocked(api.getLessonNotes).mockResolvedValue([note]);
    vi.mocked(api.deleteLessonNote).mockResolvedValue(undefined);
    render(<SavedNotes courseId={1} onOpenLesson={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete", hidden: true }));
    expect(api.deleteLessonNote).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Calvin cycle")).toBeNull());
    expect(api.deleteLessonNote).toHaveBeenCalledWith(1, 9);
  });

  it("shows nothing when there are no notes", async () => {
    const { container } = render(<SavedNotes courseId={1} onOpenLesson={vi.fn()} />);
    await waitFor(() => expect(api.getLessonNotes).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
