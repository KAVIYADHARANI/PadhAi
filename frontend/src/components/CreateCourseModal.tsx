import React, { useState } from "react";
import { X, Plus } from "lucide-react";
import { Dialog, ErrorNote } from "./ui";
import { CreateCourseInput } from "../types";

interface CreateCourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (input: CreateCourseInput) => Promise<void>;
}

export const CreateCourseModal: React.FC<CreateCourseModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState("");
  const [goalDays, setGoalDays] = useState(14);
  const [hoursPerDay, setHoursPerDay] = useState(2.0);
  const [level, setLevel] = useState<"beginner" | "intermediate" | "advanced">(
    "intermediate"
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a course name");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        goal_days: Number(goalDays),
        hours_per_day: Number(hoursPerDay),
        level,
      });
      setName("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create course");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog label="Create New Course" onClose={onClose}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-xl">Create New Course</h2>
        <button type="button" onClick={onClose} className="btn text-muted" aria-label="Close modal">
          <X size={20} aria-hidden />
        </button>
      </div>

      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="course-name" className="mb-1 block font-bold text-heading">Course Title</label>
          <input id="course-name" autoFocus type="text" required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Operating Systems & Architecture" className="field" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="course-days" className="mb-1 block font-bold text-heading">Target Days</label>
            <input id="course-days" type="number" min={1} max={365} required value={goalDays} onChange={(e) => setGoalDays(parseInt(e.target.value) || 1)} className="field" />
          </div>
          <div>
            <label htmlFor="course-hours" className="mb-1 block font-bold text-heading">Hours / Day</label>
            <input id="course-hours" type="number" min={0.5} max={12} step={0.5} required value={hoursPerDay} onChange={(e) => setHoursPerDay(parseFloat(e.target.value) || 0.5)} className="field" />
          </div>
        </div>
        <fieldset>
          <legend className="mb-1 font-bold text-heading">Difficulty Level</legend>
          <div className="flex flex-wrap gap-2">
            {(["beginner", "intermediate", "advanced"] as const).map((lvl) => (
              <button type="button" key={lvl} aria-pressed={level === lvl} onClick={() => setLevel(lvl)}
                className={`btn flex-1 border capitalize ${level === lvl ? "border-primary bg-primary-light text-primary-hover dark:text-primary" : "border-control-border text-body"}`}>
                {lvl}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-3 border-t border-line pt-4">
          <button type="button" onClick={onClose} disabled={submitting} className="btn-quiet">Cancel</button>
          <button type="submit" disabled={submitting} className="btn-primary">
            <Plus size={20} aria-hidden /> {submitting ? "Creating..." : "Create Course"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
