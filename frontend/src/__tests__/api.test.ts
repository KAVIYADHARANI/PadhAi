import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { api, ApiError, MAX_UPLOAD_MB, ALLOWED_EXTENSIONS } from "../services/api";
import * as firebaseService from "../services/firebase";

vi.mock("../services/firebase", () => ({
  getAuthToken: vi.fn(),
  auth: {},
}));

describe("API Service Client", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("exports upload limits and extensions conforming to backend specification", () => {
    expect(MAX_UPLOAD_MB).toBe(25);
    expect(ALLOWED_EXTENSIONS).toEqual([".pdf"]); // I1: images rejected until OCR exists
  });

  it("attaches Firebase Bearer token when user is authenticated", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("test-firebase-id-token");

    let capturedHeaders: Headers | undefined;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      capturedHeaders = init?.headers as Headers;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      });
    });

    const courses = await api.getCourses();
    expect(courses).toEqual([]);
    expect(capturedHeaders?.get("Authorization")).toBe("Bearer test-firebase-id-token");
  });

  it("sends the browser timezone with the dashboard summary request", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce(null);
    let capturedUrl = "";
    global.fetch = vi.fn().mockImplementation((url: string) => {
      capturedUrl = url;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
    });

    await api.getDashboardSummary("Asia/Kolkata");
    expect(capturedUrl).toMatch(/\/api\/dashboard\?tz=Asia%2FKolkata$/);

    await api.getDashboardSummary();
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(capturedUrl).toContain(`tz=${encodeURIComponent(browserTz)}`);
  });

  it("reads the PDF names of a saved reply back from its source list", async () => {
    const content =
      "Cells divide.\n\n**Sources:**\n- [doc p.3] `bio.pdf` — Page 3\n- [doc p.3] `lab (1).pdf` — Page 3";
    const messages = [{ role: "user", content: "Why?" }, { role: "assistant", content }];
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ messages }) });

    const history = await api.getChatHistory(1);
    expect(history.messages[0].sources).toBeUndefined();
    expect(history.messages[1].sources).toEqual([
      { document_name: "bio.pdf", page: 3 },
      { document_name: "lab (1).pdf", page: 3 },
    ]);
  });

  it("sends request without Authorization header when no user is signed in", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce(null);

    let capturedHeaders: Headers | undefined;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      capturedHeaders = init?.headers as Headers;
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ id: 1, email: "learner@example.com" }),
      });
    });

    const me = await api.getMe();
    expect(me.id).toBe(1);
    expect(capturedHeaders?.get("Authorization")).toBeNull();
  });

  it("throws ApiError with detail message on non-200 responses", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValue("token");

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ detail: "Course not found" }),
    });

    await expect(api.getCourses()).rejects.toThrow(ApiError);
    await expect(api.getCourses()).rejects.toMatchObject({
      status: 404,
      message: "Course not found",
    });
  });

  it("refreshes Firebase token with forceRefresh=true and retries once on 401 response", async () => {
    // First call returns stale token, retry call returns fresh token
    vi.mocked(firebaseService.getAuthToken)
      .mockResolvedValueOnce("stale-token")
      .mockResolvedValueOnce("fresh-token")
      .mockResolvedValueOnce("fresh-token");

    const authHeadersSent: string[] = [];
    let callCount = 0;

    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      callCount++;
      const headers = init?.headers as Headers;
      authHeadersSent.push(headers.get("Authorization") || "");

      if (callCount === 1) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: () => Promise.resolve({ detail: "Invalid or expired token" }),
        });
      }

      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([{ id: 1, name: "Algorithms" }]),
      });
    });

    const courses = await api.getCourses();
    expect(courses).toEqual([{ id: 1, name: "Algorithms" }]);
    expect(callCount).toBe(2);
    expect(authHeadersSent).toEqual(["Bearer stale-token", "Bearer fresh-token"]);
    expect(firebaseService.getAuthToken).toHaveBeenCalledWith(true);
  });

  it("throws ApiError if 401 persists after retry without entering an infinite loop", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValue("token");

    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(() => {
      callCount++;
      return Promise.resolve({
        ok: false,
        status: 401,
        json: () => Promise.resolve({ detail: "Invalid or expired token" }),
      });
    });

    await expect(api.getCourses()).rejects.toThrow(ApiError);
    expect(callCount).toBe(2); // exactly 1 initial + 1 retry
  });

  it("creates course with JSON payload", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    let requestBody: string | undefined;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      requestBody = init?.body as string;
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            id: 10,
            user_id: 1,
            name: "Data Structures",
            goal_days: 10,
            hours_per_day: 2,
            level: "intermediate",
            created_at: "2026-10-24T00:00:00Z",
          }),
      });
    });

    const created = await api.createCourse({
      name: "Data Structures",
      goal_days: 10,
      hours_per_day: 2,
      level: "intermediate",
    });

    expect(created.id).toBe(10);
    expect(created.name).toBe("Data Structures");
    expect(requestBody).toBeDefined();
    expect(JSON.parse(requestBody!)).toEqual({
      name: "Data Structures",
      goal_days: 10,
      hours_per_day: 2,
      level: "intermediate",
    });
  });

  it("deletes course via DELETE request and handles 204 No Content", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    let methodUsed = "";
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      methodUsed = init?.method || "";
      return Promise.resolve({
        ok: true,
        status: 204,
      });
    });

    await api.deleteCourse(42);
    expect(methodUsed).toBe("DELETE");
  });

  it("uploads document using multipart FormData without JSON content type", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    let capturedInit: RequestInit | undefined;
    global.fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      capturedInit = init;
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            id: 1,
            course_id: 5,
            user_id: 1,
            filename: "syllabus.pdf",
            file_hash: "hash123",
            mime_type: "application/pdf",
            size_bytes: 1024,
            status: "queued",
            created_at: "2026-10-24T00:00:00Z",
          }),
      });
    });

    const dummyFile = new File(["dummy content"], "syllabus.pdf", {
      type: "application/pdf",
    });

    const doc = await api.uploadDocument(5, dummyFile);
    expect(doc.id).toBe(1);
    expect(doc.status).toBe("queued");
    expect(capturedInit?.body).toBeInstanceOf(FormData);
    // Header Content-Type must not be forced to application/json so browser sets boundary
    const headers = capturedInit?.headers as Headers;
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("fetches course documents via getCourseDocuments", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve([
          {
            id: 1,
            course_id: 5,
            filename: "syllabus.pdf",
            size_bytes: 2048,
            status: "ready",
            created_at: "2026-10-24T00:00:00Z",
          },
        ]),
    });

    const docs = await api.getCourseDocuments(5);
    expect(docs).toHaveLength(1);
    expect(docs[0].id).toBe(1);
    expect(docs[0].status).toBe("ready");
    expect(docs[0].filename).toBe("syllabus.pdf");
  });

  it("posts break telemetry to /api/sessions/{id}/breaks", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    let requestedUrl = "";
    global.fetch = vi.fn().mockImplementation((url: string) => {
      requestedUrl = url;
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            id: 7,
            session_id: 12,
            user_id: 1,
            break_type: "pomodoro_break",
            outcome: "accepted",
            cooldown_at_time_s: 900,
            created_at: "2026-10-24T00:00:00Z",
          }),
      });
    });

    const res = await api.recordBreakEvent(12, {
      break_type: "pomodoro_break",
      outcome: "accepted",
      cooldown_at_time_s: 900,
    });

    expect(requestedUrl).toBe("/api/sessions/12/breaks");
    expect(res.outcome).toBe("accepted");
  });

  it("parses SSE route_source (source), replace (reply), and invokes onDone once", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");

    const sseBody = [
      'event: agent\ndata: {"agent":"tutor","confidence":1.0}\n\n',
      'event: route_source\ndata: {"source":"rule"}\n\n',
      'event: token\ndata: {"token":"Draft "}\n\n',
      'event: replace\ndata: {"reply":"I could not verify this from your uploaded course documents."}\n\n',
      'event: citations\ndata: {"citations":[],"sources":[]}\n\n',
      'event: done\ndata: {"status":"completed"}\n\n',
    ].join("");

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(sseBody));
        controller.close();
      },
    });

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
    });

    const onRouteSource = vi.fn();
    const onReplace = vi.fn();
    const onDone = vi.fn();

    await api.streamChatMessage(
      1,
      { message: "Explain caches" },
      { onRouteSource, onReplace, onDone }
    );

    expect(onRouteSource).toHaveBeenCalledWith("rule");
    expect(onReplace).toHaveBeenCalledWith(
      "I could not verify this from your uploaded course documents."
    );
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("keeps an SSE event that arrives in two network chunks", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValueOnce("token");
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('event: citations\ndata: {"citations":["[doc'));
        controller.enqueue(encoder.encode(' p.3]"],"sources":[]}\n\n'));
        controller.close();
      },
    });
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, body: stream });
    const onCitations = vi.fn();

    await api.streamChatMessage(1, { message: "Explain caches" }, { onCitations });

    expect(onCitations).toHaveBeenCalledWith(["[doc p.3]"], []);
  });

  it("turns a validation error list into readable text", async () => {
    vi.mocked(firebaseService.getAuthToken).mockResolvedValue("token");
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: () =>
        Promise.resolve({
          detail: [{ loc: ["body", "name"], msg: "String should have at most 255 characters" }],
        }),
    });
    await expect(api.getCourses()).rejects.toMatchObject({
      message: "name: String should have at most 255 characters",
    });
  });
});
