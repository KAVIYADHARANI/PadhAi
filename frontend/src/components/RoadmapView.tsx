import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  RefreshCw,
  Sparkles,
  Target,
  ArrowRight,
} from "lucide-react";
import { MASCOT_NAME } from "../brand";
import { api, ApiError } from "../services/api";
import { ErrorNote } from "./ui";
import { Course, Document, RoadmapItem, RoadmapProgress } from "../types";

interface RoadmapViewProps {
  course: Course;
  onGoToMaterials: () => void;
  onOpenLesson?: (item: RoadmapItem, taskId: string) => void;
}

export const RoadmapView: React.FC<RoadmapViewProps> = ({
  course,
  onGoToMaterials,
  onOpenLesson,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [replanning, setReplanning] = useState<boolean>(false);
  const [roadmap, setRoadmap] = useState<RoadmapProgress | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showConfirmRegenerate, setShowConfirmRegenerate] = useState<boolean>(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [roadmapRes, docsRes] = await Promise.all([
        api.getCourseRoadmap(course.id),
        api.getCourseDocuments(course.id),
      ]);
      setRoadmap(roadmapRes);
      setDocuments(docsRes);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to load study roadmap.");
      }
    } finally {
      setLoading(false);
    }
  }, [course.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleGenerateRoadmap = async (overwrite = false) => {
    setGenerating(true);
    setError(null);
    setShowConfirmRegenerate(false);
    try {
      const res = await api.generateCourseRoadmap(course.id, overwrite);
      setRoadmap(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to generate roadmap. Please check your uploaded materials.");
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleReplanRoadmap = async () => {
    setReplanning(true);
    setError(null);
    try {
      const res = await api.replanCourseRoadmap(course.id);
      setRoadmap(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to re-plan roadmap from mastery.");
      }
    } finally {
      setReplanning(false);
    }
  };

  const handleToggleTask = async (
    item: RoadmapItem,
    taskId: string,
    currentCompleted: boolean
  ) => {
    setUpdatingTaskId(taskId);
    setError(null);
    try {
      const updated = await api.updateRoadmapItem(course.id, item.id, {
        task_id: taskId,
        task_completed: !currentCompleted,
      });

      setRoadmap((prev) => {
        if (!prev) return prev;
        const newItems = prev.items.map((i) => (i.id === item.id ? updated : i));
        let totalTasks = 0;
        let completedTasks = 0;
        let completedDays = 0;

        for (const it of newItems) {
          if (it.completed) completedDays += 1;
          for (const t of it.tasks) {
            totalTasks += 1;
            if (t.completed) completedTasks += 1;
          }
        }

        const percent =
          totalTasks > 0
            ? Math.round((completedTasks / totalTasks) * 1000) / 10
            : 0;

        return {
          ...prev,
          completed_days: completedDays,
          completed_tasks: completedTasks,
          total_tasks: totalTasks,
          percent_complete: percent,
          items: newItems,
        };
      });
    } catch (err) {
      setError(`Not saved: ${err instanceof ApiError ? err.message : "check your connection."}`);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleToggleDay = async (item: RoadmapItem) => {
    setError(null);
    try {
      const updated = await api.updateRoadmapItem(course.id, item.id, {
        completed: !item.completed,
      });

      setRoadmap((prev) => {
        if (!prev) return prev;
        const newItems = prev.items.map((i) => (i.id === item.id ? updated : i));
        let totalTasks = 0;
        let completedTasks = 0;
        let completedDays = 0;

        for (const it of newItems) {
          if (it.completed) completedDays += 1;
          for (const t of it.tasks) {
            totalTasks += 1;
            if (t.completed) completedTasks += 1;
          }
        }

        const percent =
          totalTasks > 0
            ? Math.round((completedTasks / totalTasks) * 1000) / 10
            : 0;

        return {
          ...prev,
          completed_days: completedDays,
          completed_tasks: completedTasks,
          total_tasks: totalTasks,
          percent_complete: percent,
          items: newItems,
        };
      });
    } catch (err) {
      setError(`Not saved: ${err instanceof ApiError ? err.message : "check your connection."}`);
    }
  };

  // Inspect ingestion readiness
  const readyDocs = documents.filter((d) => d.status === "ready");
  const inProgressDocs = documents.filter((d) =>
    ["queued", "processing"].includes(d.status)
  );

  if (loading) {
    return (
      <div className="bg-surface rounded-2xl p-12 text-center border border-line shadow-card space-y-4">
        <RefreshCw className="w-8 h-8 text-primary animate-spin mx-auto" />
        <p className="text-sm font-semibold text-heading">
          Loading your personalized study roadmap...
        </p>
      </div>
    );
  }

  const hasRoadmap = roadmap && roadmap.items && roadmap.items.length > 0;

  // "Today": the first lesson not yet done.
  const upNext = hasRoadmap
    ? roadmap.items.flatMap((item) => item.tasks.map((task) => ({ item, task }))).find((x) => !x.task.completed)
    : undefined;

  return (
    <div className="space-y-6">
      {upNext && onOpenLesson && (
        <section className="flex flex-col items-center gap-3 rounded-lg bg-tutor-stage px-4 pt-4 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-2 self-center pb-4 text-center sm:text-left">
            <p className="text-sm text-muted">Day {upNext.item.day} · {upNext.item.topic_name}</p>
            <h2 className="text-xl">{upNext.task.task}</h2>
            <button type="button" className="btn-primary" onClick={() => onOpenLesson(upNext.item, upNext.task.id)}>
              Start today's lesson <ArrowRight size={20} aria-hidden />
            </button>
          </div>
        </section>
      )}
      {/* Error notification */}
      {error && <ErrorNote message={error} onRetry={loadData} />}

      {/* Case 1: Ingestion in progress */}
      {inProgressDocs.length > 0 && !hasRoadmap && (
        <div className="bg-warning-light/40 rounded-2xl p-8 border border-warning/30 space-y-4 text-center shadow-card">
          <RefreshCw className="w-10 h-10 text-warning animate-spin mx-auto" />
          <h3 className="text-lg font-bold text-heading">Ingestion in Progress</h3>
          <p className="text-xs text-muted max-w-md mx-auto">
            {inProgressDocs.length} document(s) are still being read.
            Your study roadmap will be ready to
            generate as soon as processing finishes.
          </p>
          <button
            onClick={loadData}
            className="px-4 py-2 rounded-btn text-xs font-bold bg-warning-light text-warning hover:opacity-90 transition border border-warning/30 min-h-[44px]"
          >
            Check Status
          </button>
        </div>
      )}

      {/* Case 2: Insufficient materials (no ready docs) */}
      {readyDocs.length === 0 && inProgressDocs.length === 0 && !hasRoadmap && (
        <div className="bg-surface rounded-2xl p-8 sm:p-12 border border-line shadow-card text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-primary-light border border-primary/20 flex items-center justify-center mx-auto text-primary">
            <Calendar className="w-7 h-7" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h3 className="text-xl font-bold text-heading">Source Material Needed</h3>
            <p className="text-xs text-muted leading-relaxed">
              To build a structured syllabus roadmap, {MASCOT_NAME} needs course notes,
              textbook chapters, or lecture slides. Upload your materials in the
              Knowledge Base to start.
            </p>
          </div>
          <div>
            <button
              onClick={onGoToMaterials}
              className="px-6 py-3 rounded-btn text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover transition shadow-sm inline-flex items-center gap-2 min-h-[44px]"
            >
              <span>Go to Knowledge Base</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Case 3: Ready to generate roadmap for the first time */}
      {readyDocs.length > 0 && !hasRoadmap && inProgressDocs.length === 0 && (
        <div className="bg-surface rounded-2xl p-8 sm:p-12 border border-line shadow-card text-center space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-primary-light border border-primary/20 flex items-center justify-center mx-auto text-primary">
            <Sparkles className="w-8 h-8" />
          </div>
          <div className="space-y-2 max-w-lg mx-auto">
            <h3 className="text-2xl font-extrabold text-heading">
              Create Your Personalized Study Roadmap
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              {MASCOT_NAME} will analyze {readyDocs.length} uploaded document(s),
              sequence the key topics logically over your target of{" "}
              <strong className="text-primary">{course.goal_days} days</strong> at{" "}
              <strong className="text-primary">{course.hours_per_day} hours/day</strong>,
              and produce actionable daily study milestones.
            </p>
          </div>

          <div className="inline-flex items-center gap-6 px-6 py-3 rounded-xl bg-subtle border border-line text-xs text-body flex-wrap justify-center">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary" />
              <span>{course.goal_days} Study Days</span>
            </div>
            <div className="h-4 w-px bg-line hidden sm:block" />
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-primary" />
              <span>{course.hours_per_day} Hours/Day</span>
            </div>
            <div className="h-4 w-px bg-line hidden sm:block" />
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-primary" />
              <span className="capitalize">{course.level} Level</span>
            </div>
          </div>

          <div>
            <button
              onClick={() => handleGenerateRoadmap(false)}
              disabled={generating}
              className="px-8 py-3.5 rounded-btn text-xs font-bold bg-primary text-on-primary hover:bg-primary-hover transition shadow-sm inline-flex items-center gap-2 disabled:opacity-50 min-h-[44px]"
            >
              {generating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Syllabus Topics & Roadmap...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate Roadmap with {MASCOT_NAME}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Case 4: Roadmap exists */}
      {hasRoadmap && (
        <>
          <section className="card space-y-4" aria-labelledby="plan-heading">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="plan-heading" className="text-xl">Your study plan</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-quiet" onClick={handleReplanRoadmap} disabled={replanning || generating}
                  title="Keeps what you finished and plans the remaining days again from your latest topic mastery">
                  <Sparkles size={18} aria-hidden className={replanning ? "animate-spin" : ""} /> {replanning ? "Re-planning..." : "Re-plan from Mastery"}
                </button>
                <button type="button" className="btn-quiet" onClick={() => setShowConfirmRegenerate(true)} disabled={generating || replanning}>
                  <RefreshCw size={18} aria-hidden className={generating ? "animate-spin" : ""} /> Regenerate Plan
                </button>
              </div>
            </div>

            {showConfirmRegenerate && (
              <div role="alert" className="flex flex-wrap items-center gap-3 rounded border border-warning/40 bg-warning-tint p-3 text-warning">
                <p className="min-w-0 flex-1"><b>Start the plan again?</b> The new plan is built from your current notes, and every ticked task is reset.</p>
                <button type="button" className="btn-quiet" onClick={() => setShowConfirmRegenerate(false)}>Cancel</button>
                <button type="button" className="btn-quiet" onClick={() => handleGenerateRoadmap(true)}>Yes, Regenerate</button>
              </div>
            )}

            <div className="space-y-2">
              <p className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span>{roadmap.completed_tasks} of {roadmap.total_tasks} tasks done, {roadmap.completed_days} of {roadmap.total_days} days finished</span>
                <span className="font-bold text-heading">{roadmap.percent_complete}%</span>
              </p>
              <div className="h-2 rounded-full bg-subtle" aria-hidden="true">
                <div className="h-2 rounded-full bg-primary" style={{ width: `${roadmap.percent_complete}%` }} />
              </div>
            </div>
          </section>

          {roadmap.items.map((item) => (
            <section key={item.id} className="card space-y-4" aria-labelledby={`day-${item.id}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-muted">Day {item.day} · {item.topic_name} · about {item.estimated_minutes} min</p>
                  <h3 id={`day-${item.id}`} className="text-lg">{item.title}</h3>
                </div>
                <button type="button" className="btn-quiet text-sm" aria-pressed={item.completed} onClick={() => handleToggleDay(item)}>
                  <CheckCircle2 size={18} aria-hidden className={item.completed ? "text-success" : ""} /> {item.completed ? "Completed" : "Mark Done"}
                </button>
              </div>

              {item.learning_objectives?.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">{item.learning_objectives.map((obj, idx) => <li key={idx}>{obj}</li>)}</ul>
              )}

              <ul className="divide-y divide-line border-t border-line">
                {item.tasks.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                    <label className="flex min-h-[44px] min-w-[12rem] flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={task.completed} disabled={updatingTaskId === task.id}
                        onChange={() => handleToggleTask(item, task.id, task.completed)} className="h-5 w-5 shrink-0 accent-primary" />
                      <span className={task.completed ? "text-muted line-through" : "text-heading"}>{task.task}</span>
                    </label>
                    <span className="flex items-center gap-3">
                      <span className="text-sm text-muted">{task.estimated_minutes} min</span>
                      {onOpenLesson && (
                        <button type="button" className="btn-quiet text-sm" onClick={() => onOpenLesson(item, task.id)}>
                          <BookOpen size={18} aria-hidden /> {task.completed ? "Review Lesson" : "Start Learning"}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
};
