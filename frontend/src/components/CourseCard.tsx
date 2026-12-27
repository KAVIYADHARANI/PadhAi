import React, { useState } from "react";
import { ArrowRight, Trash2 } from "lucide-react";
import { Course } from "../types";

interface CourseCardProps {
  course: Course;
  onSelect: (course: Course) => void;
  onDelete: (courseId: number) => Promise<void>;
}

export const CourseCard: React.FC<CourseCardProps> = ({ course, onSelect, onDelete }) => {
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm(`Are you sure you want to delete course "${course.name}"?`)) return;
    setDeleting(true);
    try {
      await onDelete(course.id);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <li className="flex min-w-0 items-stretch gap-1">
      <button type="button" onClick={() => onSelect(course)} className="card-interactive flex min-w-0 flex-1 items-center justify-between gap-3 p-4 text-left">
        <span className="min-w-0">
          <span className="block font-extrabold text-heading">{course.name}</span>
          <span className="text-sm text-muted">{course.goal_days} days · {course.hours_per_day} h a day · {course.level}</span>
        </span>
        <ArrowRight size={20} aria-hidden className="shrink-0" />
      </button>
      <button type="button" onClick={handleDelete} disabled={deleting} className="btn text-muted hover:text-error" aria-label={`Delete ${course.name}`} title="Delete Course">
        <Trash2 size={20} aria-hidden />
      </button>
    </li>
  );
};
