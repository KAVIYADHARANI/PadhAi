import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Flame, Layers, Mic, MicOff, Plus, Target, X } from "lucide-react";
import { MASCOT_NAME } from "../brand";
import { Course, CreateCourseInput, CourseTab } from "../types";
import { api, DashboardSummary } from "../services/api";
import { navigate } from "../router";
import { CourseCard } from "../components/CourseCard";
import { CreateCourseModal } from "../components/CreateCourseModal";
import { FocusChart } from "../components/FocusChart";
import { Tutor } from "../components/tutor/Tutor";
import { CompanionChat } from "../components/buddy/CompanionChat";
import { pickCourse } from "../services/pickCourse";
import { useSpeechRecognition } from "../services/voice";
import { useTutorOpen } from "../hooks/useTutorOpen";
import { ErrorNote } from "../components/ui";

interface DashboardPageProps {
  onSelectCourse: (course: Course, tab?: CourseTab) => void;
  onNavigatePrivacy?: () => void;
}

const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export const DashboardPage: React.FC<DashboardPageProps> = ({ onSelectCourse }) => {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  // Measured summary across all courses; null until loaded (or if it failed).
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [open, setOpen] = useTutorOpen();
  const askBox = useRef<HTMLInputElement>(null);
  // Questions from home. Answers come from one course's notes; code works out which.
  const [question, setQuestion] = useState("");
  const [finding, setFinding] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ course: Course; text: string; matched: boolean; n: number } | null>(null);

  const { isListening, transcript, error: micError, startListening, stopListening, resetTranscript } = useSpeechRecognition();
  // Spoken words fill the box; the student still presses Ask.
  useEffect(() => {
    if (transcript) setQuestion(transcript);
  }, [transcript]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSummaryError(null);
    const [list, figures] = await Promise.allSettled([api.getCourses(), api.getDashboardSummary()]);
    if (list.status === "fulfilled") setCourses(list.value);
    else setError(message(list.reason, "Your courses could not be loaded."));
    if (figures.status === "fulfilled") setSummary(figures.value);
    else setSummaryError(message(figures.reason, "the request failed"));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateCourse = async (input: CreateCourseInput) => {
    const created = await api.createCourse(input);
    setCourses((prev) => [created, ...prev]);
    onSelectCourse(created, "materials"); // the next thing to do is upload notes
  };

  const handleDeleteCourse = async (courseId: number) => {
    setDeleteError(null);
    try {
      await api.deleteCourse(courseId);
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
    } catch (err) {
      setDeleteError(`The course was not deleted: ${message(err, "the request failed")}`);
    }
  };

  const ask = async (fallback: Course) => {
    const text = question.trim();
    if (!text || finding) return;
    stopListening();
    resetTranscript();
    setFinding(true);
    setAskError(null);
    try {
      const lists = await Promise.all(courses.map(async (c) => [c.id, await api.getCourseTopics(c.id)] as const));
      const found = pickCourse(text, courses, Object.fromEntries(lists));
      setAsked((prev) => ({ course: found ?? fallback, text, matched: !!found, n: (prev?.n ?? 0) + 1 }));
      setQuestion("");
    } catch (err) {
      setAskError(`Your question was not sent: ${message(err, "the request failed")}`);
    } finally {
      setFinding(false);
    }
  };

  const mastery = summary?.mastery ?? [];
  const weakest = [...mastery].sort((a, b) => a.mastery_pct - b.mastery_pct)[0];
  // The main button opens one course, so the heading names that course.
  const next = courses.find((c) => c.id === weakest?.course_id) ?? courses[0];
  // Today's job: the first unfinished task in that course's study plan. Code picks it, no AI call.
  const nextId = next?.id;
  const [today, setToday] = useState<{ courseId: number; itemId?: number; taskId?: string; task?: string; error?: string } | null>(null);
  useEffect(() => {
    if (!nextId) return;
    let live = true;
    api.getCourseRoadmap(nextId).then(
      (plan) => {
        const open = plan.items.flatMap((i) => i.tasks.map((t) => ({ itemId: i.id, t }))).find((x) => !x.t.completed);
        if (live) setToday({ courseId: nextId, itemId: open?.itemId, taskId: open?.t.id, task: open?.t.task });
      },
      (err) => live && setToday({ courseId: nextId, error: message(err, "the request failed") }),
    );
    return () => { live = false; };
  }, [nextId]);
  const plan = today && today.courseId === nextId ? today : null;
  const trend = summary?.trend ?? [];
  const hasTrend = trend.some((d) => d.focus_pct !== null || d.drowsy_minutes !== null);
  const streak = summary?.streak_days ?? 0;
  const focusAvg = summary?.focus_avg_7d == null ? "—" : `${Math.round(summary.focus_avg_7d * 100)}%`;
  const emptyBox = "rounded border border-dashed border-line bg-subtle p-4 text-muted";

  return (
    // Wide screens keep a free column for her; elsewhere the last content can scroll clear of her.
    <div className={error || (!loading && !courses.length) ? "pb-24" : asked ? "pb-24 xl:pr-[26rem]" : open ? "pb-80 xl:pb-24 xl:pr-[21rem]" : "pb-24"}>
    <div className="mx-auto max-w-5xl space-y-6 px-3 pt-6 sm:px-6">
      {loading ? (
        <div role="status" className="space-y-4">
          <p className="text-muted">Loading your courses…</p>
          <div className="h-40 animate-pulse rounded-lg bg-subtle" />
          <div className="h-24 animate-pulse rounded-lg bg-subtle" />
        </div>
      ) : error ? (
        <div className="card flex flex-col items-center gap-3">
          <span className="h-36 w-36"><Tutor size="stage" state="gentle_nudge" /></span>
          <ErrorNote message={error} onRetry={load} />
        </div>
      ) : courses.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 text-center">
          <span className="h-44 w-44"><Tutor size="stage" isTalking /></span>
          <h1 className="text-2xl">No courses yet</h1>
          <p className="max-w-md text-muted">Create a course, upload your notes, then ask {MASCOT_NAME} about them.</p>
          <button type="button" className="btn-primary" onClick={() => setIsModalOpen(true)}>
            <Plus size={20} aria-hidden /> Create Course
          </button>
        </div>
      ) : (
        <>
        <section className="space-y-3 rounded-lg bg-tutor-stage p-4 text-center sm:p-6 sm:text-left">
          <h1 className="text-2xl md:text-3xl">Carry on with {next.name}</h1>
          <p>
            {weakest && weakest.course_id === next.id
              ? `Your weakest topic there is ${weakest.topic}, at ${Math.round(weakest.mastery_pct)}%.`
              : "Open it to see today's lesson."}
            {summary && summary.due_cards > 0 ? ` Cards due for review: ${summary.due_cards}.` : ""}
          </p>
          {plan?.task && <p className="text-sm font-bold text-heading">Today: {plan.task}</p>}
          {plan?.error && <p role="alert" className="text-sm text-error">Your study plan could not be loaded: {plan.error}</p>}
          {plan?.taskId ? (
            <button type="button" className="btn-primary" onClick={() => navigate({ name: "lesson", courseId: next.id, itemId: plan.itemId!, taskId: plan.taskId! })}>
              Start today's lesson <ArrowRight size={20} aria-hidden />
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => onSelectCourse(next)}>
              Open {next.name} <ArrowRight size={20} aria-hidden />
            </button>
          )}
        </section>
        {/* The teacher waits in the corner, ready for a question. */}
        <div className="fixed bottom-2 right-2 z-40 flex max-w-[calc(100vw-1rem)] flex-col items-center gap-1">
          {asked && (
            <>
              <p role="status" className="rounded-full border border-line bg-surface px-3 py-1 text-sm font-bold text-heading shadow-2">
                {asked.matched ? `From your ${asked.course.name} notes` : `No subject matched, so asking ${asked.course.name}`}
              </p>
              <CompanionChat
                key={asked.n}
                courseId={asked.course.id}
                initialMessage={asked.text}
                onClose={() => setAsked(null)}
                onMinimize={() => setAsked(null)}
                onRequestBreak={() => {}} // no study timer runs on the home screen
                onNavigateToQuiz={() => onSelectCourse(asked.course, "quiz")}
                onNavigateToFlashcards={() => onSelectCourse(asked.course, "flashcards")}
                onNavigate={(tab) => onSelectCourse(asked.course, tab)}
              />
            </>
          )}
          {/* One square card around her and the question box; closed, a small button. */}
          {!asked && !open && (
            <Tutor size="head" onTap={() => setOpen(true)} ariaLabel="Ask a question" className="h-16 w-16 border border-control-border shadow-3" />
          )}
          {!asked && open && (
            <div className="relative flex w-80 max-w-full flex-col items-center gap-2 rounded-lg border border-control-border bg-surface p-3 shadow-3">
              <button type="button" className="btn absolute right-0 top-0 text-muted" onClick={() => setOpen(false)} aria-label="Hide question box">
                <X size={16} aria-hidden />
              </button>
              <Tutor onTap={() => askBox.current?.focus()} ariaLabel="Ask a question" className="h-28 w-28 sm:h-44 sm:w-44" />
              <form className="flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); ask(next); }}>
                <input ref={askBox} aria-label="Ask me anything" placeholder="Ask me anything…" value={question} disabled={finding}
                  onChange={(e) => setQuestion(e.target.value)} className="field min-w-0 flex-1 rounded-full text-sm" />
                <button type="button" className={isListening ? "btn text-error" : "btn text-muted"} onClick={isListening ? stopListening : startListening}
                  aria-label={isListening ? "Stop microphone" : "Start microphone"}>
                  {isListening ? <MicOff size={20} aria-hidden /> : <Mic size={20} aria-hidden />}
                </button>
                <button type="submit" className="btn-quiet" disabled={finding || !question.trim()}>{finding ? "Finding…" : "Ask"}</button>
              </form>
              {isListening && <p role="status" className="text-sm text-muted">Listening…</p>}
              {(askError || micError) && <p role="alert" className="text-sm text-error">{askError || micError}</p>}
            </div>
          )}
        </div>
        </>
      )}

      {!loading && (
        <>
          {summaryError && <ErrorNote message={`Your progress figures could not be loaded: ${summaryError}`} onRetry={load} />}

          <dl className="flex flex-wrap gap-3 [&>div]:min-w-[9rem] [&>div]:flex-1">
            {streak > 0 && (
              <div className="card">
                <dt className="flex items-center gap-2 text-sm text-muted"><Flame size={16} aria-hidden /> Days in a row</dt>
                <dd className="text-2xl font-extrabold text-heading">{streak}-Day Streak</dd>
              </div>
            )}
            <div className="card">
              <dt className="flex items-center gap-2 text-sm text-muted"><Layers size={16} aria-hidden /> Cards due</dt>
              <dd className="text-2xl font-extrabold text-heading" data-testid="due-cards">{summary ? summary.due_cards : "—"}</dd>
            </div>
            <div className="card">
              <dt className="flex items-center gap-2 text-sm text-muted"><Target size={16} aria-hidden /> Focus, last 7 days</dt>
              <dd className="text-2xl font-extrabold text-heading" data-testid="focus-avg"
                title={summary?.focus_avg_7d == null ? "No focus data recorded in the last 7 days" : undefined}>
                {focusAvg}
              </dd>
            </div>
          </dl>

          {!error && courses.length > 0 && (
            <section className="space-y-3" aria-labelledby="courses-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="courses-heading" className="text-xl">Your courses</h2>
                <button type="button" className="btn-quiet" onClick={() => setIsModalOpen(true)}>
                  <Plus size={20} aria-hidden /> New Course
                </button>
              </div>
              {deleteError && <ErrorNote message={deleteError} />}
              <ul className="grid gap-3 sm:grid-cols-2">
                {courses.map((course) => (
                  <CourseCard key={course.id} course={course} onSelect={onSelectCourse} onDelete={handleDeleteCourse} />
                ))}
              </ul>
            </section>
          )}

          {summary && (
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              <section className="card min-w-0 space-y-3">
                <h2 className="text-lg">Topic mastery</h2>
                <p className="text-sm text-muted">From your quiz answers.</p>
                {mastery.length === 0 ? (
                  <p className={emptyBox} data-testid="mastery-empty">No quiz answers yet. Take a practice quiz in a course to see topic mastery here.</p>
                ) : (
                  mastery.map((m) => (
                    <div key={m.topic_id}>
                      <p className="flex justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">{m.topic}</span>
                        <span className="shrink-0 font-bold text-heading">{Math.round(m.mastery_pct)}%{m.mastery_pct < 60 ? " · practise" : ""}</span>
                      </p>
                      <div className="h-2 rounded-full bg-subtle" aria-hidden="true">
                        <div className={`h-2 rounded-full ${m.mastery_pct < 60 ? "bg-error" : "bg-success"}`} style={{ width: `${m.mastery_pct}%` }} />
                      </div>
                    </div>
                  ))
                )}
              </section>
              <section className="card min-w-0">
                <h2 className="text-lg">Focus, last 7 days</h2>
                {hasTrend ? (
                  <div className="mt-3"><FocusChart days={trend} /></div>
                ) : (
                  <p className={`mt-3 ${emptyBox}`} data-testid="trend-empty">
                    No focus or drowsiness data recorded in the last 7 days. Turn on the focus monitor during a study session to see trends here.
                  </p>
                )}
              </section>
            </div>
          )}
        </>
      )}

      <CreateCourseModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSubmit={handleCreateCourse} />
    </div>
    </div>
  );
};
