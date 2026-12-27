import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentUpload } from "../components/DocumentUpload";
import { api } from "../services/api";

vi.mock("../services/api", async () => {
  const actual = await vi.importActual<typeof import("../services/api")>("../services/api");
  return {
    ...actual,
    api: {
      getCourseDocuments: vi.fn().mockResolvedValue([]),
      uploadDocument: vi.fn(),
    },
  };
});

describe("DocumentUpload (I1: PDF only)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects image files with a clear message and never calls the API", async () => {
    const { api, IMAGE_UPLOAD_MESSAGE } = await import("../services/api");
    const { container } = render(<DocumentUpload courseId={1} />);
    await waitFor(() => expect(api.getCourseDocuments).toHaveBeenCalled());

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe(".pdf");
    const png = new File([new Uint8Array([137, 80, 78, 71])], "scan.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [png] } });

    expect(await screen.findByText(IMAGE_UPLOAD_MESSAGE)).toBeInTheDocument();
    expect(api.uploadDocument).not.toHaveBeenCalled();
  });

  it("can be opened from the keyboard and reports a failed load as a failure", async () => {
    vi.mocked(api.getCourseDocuments).mockRejectedValueOnce(new Error("Server said no")).mockResolvedValue([]);
    render(<DocumentUpload courseId={1} />);
    expect(screen.getByRole("button", { name: /Upload course syllabus/ })).toBeEnabled();
    expect(await screen.findByRole("alert")).toHaveTextContent("Server said no");
    expect(screen.queryByText(/No documents uploaded yet/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No documents uploaded yet/)).toBeInTheDocument();
  });
});
