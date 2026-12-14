/**
 * Weekly recap for one course: the measured 7-day numbers plus the recap text
 * written from them (GET /api/courses/{id}/recap). Shows an empty state when
 * nothing was recorded, and "Not recorded" instead of inventing a focus score.
 */

import React, { useEffect, useState } from "react";
import { CalendarCheck, Loader2 } from "lucide-react";
import { api, WeeklyRecapResponse } from "../services/api";

interface WeeklyRecapCardProps {
  courseId: number;
}

const formatMinutes = (minutes: number) => {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
};

export const WeeklyRecapCard: React.FC<WeeklyRecapCardProps> = ({ courseId }) => {
  const [recap, setRecap] = useState<WeeklyRecapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);
    api
      .getWeeklyRecap(courseId)
      .then((data) => {
        if (mounted) setRecap(data);
      })
      .catch((err: unknown) => {
        if (mounted) setError(err instanceof Error ? err.message : "Could not load the weekly recap.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [courseId]);

  const header = (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-primary-light text-primary flex items-center justify-center">
        <CalendarCheck className="w-5 h-5" />
      </div>
      <div>
        <h3 className="text-base font-bold text-heading">This Week</h3>
        <p className="text-xs text-muted">Last 7 days in this course</p>
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (loading) {
    body = (
      <div className="flex items-center gap-2 text-xs text-muted" role="status">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        <span>Loading weekly recap...</span>
      </div>
    );
  } else if (error || !recap) {
    body = <p className="text-xs text-muted">{error || "Weekly recap unavailable."}</p>;
  } else if (recap.has_activity === false) {
    body = (
      <div className="space-y-1" data-testid="weekly-recap-empty">
        <p className="text-sm font-semibold text-heading">No study activity recorded this week yet.</p>
        <p className="text-xs text-muted">
          Study sessions, quiz answers and flashcard reviews from the last 7 days will show up here.
        </p>
      </div>
    );
  } else {
    const s = recap.stats;
    const tiles: Array<{ label: string; value: string }> = s
      ? [
          { label: "Study time", value: formatMinutes(s.total_minutes) },
          { label: "Sessions", value: String(s.session_count) },
          { label: "Avg focus", value: s.avg_focus == null ? "Not recorded" : `${Math.round(s.avg_focus * 100)}%` },
          { label: "Quiz answers", value: String(s.quizzes_taken) },
          { label: "Accuracy", value: s.accuracy_pct == null ? "—" : `${Math.round(s.accuracy_pct)}%` },
          { label: "Cards reviewed", value: String(s.flashcards_reviewed) },
        ]
      : [];
    body = (
      <div className="space-y-4">
        {tiles.length > 0 && (
          <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl bg-subtle border border-line px-3 py-2">
                <dt className="text-[10px] font-semibold text-muted uppercase">{t.label}</dt>
                <dd className="text-sm font-bold text-heading">{t.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="space-y-1.5 text-xs text-body leading-relaxed">
          <p className="text-sm font-semibold text-heading">{recap.headline}</p>
          <p>{recap.summary}</p>
          <p>{recap.focus_highlight}</p>
          <p>
            <span className="font-semibold text-heading">Next week: </span>
            {recap.next_week_goal}
          </p>
        </div>
      </div>
    );
  }

  return (
    <section
      className="bg-surface rounded-2xl p-6 border border-line shadow-card space-y-4"
      aria-label="Weekly recap"
    >
      {header}
      {body}
    </section>
  );
};
