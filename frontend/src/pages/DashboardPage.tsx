import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Flame, Layers, Plus, Target } from "lucide-react";
import { MASCOT_NAME } from "../brand";
import { Course, CreateCourseInput, CourseTab } from "../types";
import { api, DashboardSummary } from "../services/api";
import { CourseCard } from "../components/CourseCard";
import { CreateCourseModal } from "../components/CreateCourseModal";
import { FocusChart } from "../components/FocusChart";
import { Tutor } from "../components/tutor/Tutor";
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

  const mastery = summary?.mastery ?? [];
  const weakest = [...mastery].sort((a, b) => a.mastery_pct - b.mastery_pct)[0];
  // The main button opens one course, so the heading names that course.
  const next = courses.find((c) => c.id === weakest?.course_id) ?? courses[0];
  const trend = summary?.trend ?? [];
  const hasTrend = trend.some((d) => d.focus_pct !== null || d.drowsy_minutes !== null);
  const streak = summary?.streak_days ?? 0;
  const focusAvg = summary?.focus_avg_7d == null ? "—" : `${Math.round(summary.focus_avg_7d * 100)}%`;
  const emptyBox = "rounded border border-dashed border-line bg-subtle p-4 text-muted";

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-6">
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
        <section className="flex flex-col items-center gap-4 rounded-lg bg-tutor-stage px-4 pt-4 sm:flex-row sm:items-end sm:px-6">
          <div className="flex-1 space-y-3 self-center pb-4 text-center sm:text-left">
            <h1 className="text-2xl md:text-3xl">Carry on with {next.name}</h1>
            <p>
              {weakest && weakest.course_id === next.id
                ? `Your weakest topic there is ${weakest.topic}, at ${Math.round(weakest.mastery_pct)}%.`
                : "Open it to see today's lesson."}
            </p>
            <button type="button" className="btn-primary" onClick={() => onSelectCourse(next)}>
              Open {next.name} <ArrowRight size={20} aria-hidden />
            </button>
          </div>
          <span className="h-44 w-44 shrink-0"><Tutor size="stage" /></span>
        </section>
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
  );
};
