import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, Save, Trash2 } from "lucide-react";
import { api, ApiError } from "../services/api";
import { sectionSources } from "../citations";
import type { Lesson, LessonNote } from "../types";
import { renderMarkdownContent } from "./buddy/CompanionChat";
import { Dialog, ErrorNote } from "./ui";

const MAX_NOTE = 50_000; // same limit as LessonNoteSave in backend/app/api/schemas.py

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Please check your connection.");
const savedOn = (note: LessonNote) =>
  `Saved ${new Date(note.updated_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`;

/** The lesson as plain text, for the student to change and add to. */
const lessonAsText = ({ content, sources }: Lesson): string => {
  const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");
  const part = (title: string, body: string) => body && `## ${title}\n${body}`;
  return [
    content.introduction,
    ...content.sections.map((s, i) =>
      part(`${i + 1}. ${s.title}`, [
        s.content,
        s.code_snippet && `\`\`\`\n${s.code_snippet}\n\`\`\``,
        s.key_concepts?.length && `**Remember:** ${s.key_concepts.join(", ")}`,
        s.source_citations?.length && `Source: ${sectionSources(s.source_citations, sources)}`,
      ].filter(Boolean).join("\n"))),
    part("Key terms", list(content.key_terms.map((k) => `**${k.term}**: ${k.definition}`))),
    ...content.worked_examples.map((e) => part(`Example: ${e.problem}`, list([...e.step_by_step_solution, e.explanation]))),
    part("Summary", [content.summary, list(content.takeaways)].filter(Boolean).join("\n")),
  ].filter(Boolean).join("\n\n");
};

/** Saved text in the board's handwriting. The shared renderer is sized for chat bubbles, so sizes are set here. */
const NoteBody: React.FC<{ note: LessonNote }> = ({ note }) => (
  <div className="break-words leading-relaxed text-heading [&_:is(h2,h3,h4)]:pt-3 [&_:is(h2,h3,h4)]:font-hand [&_:is(h2,h3,h4)]:text-2xl [&_:is(h2,h3,h4)]:text-ink-blue [&_code]:text-base [&_div]:text-lg [&_p]:text-lg [&_p]:leading-relaxed">
    {renderMarkdownContent(note.body, note.sources)}
  </div>
);

/** The student's own copy of a lesson's notes: write, save, read, change. */
export const LessonNotes: React.FC<{ courseId: number; lesson: Lesson; hidden: boolean }> = ({ courseId, lesson, hidden }) => {
  const [note, setNote] = useState<LessonNote | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // null = nothing typed since the last save

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setNote((await api.getLessonNotes(courseId)).find((n) => n.lesson_id === lesson.id) ?? null);
      setLoaded(true);
    } catch (err) {
      setLoadError(message(err));
    }
  }, [courseId, lesson.id]);
  useEffect(() => { load(); }, [load]);

  const unsaved = useRef<string | null>(null);
  unsaved.current = draft?.trim() ? draft : null;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      // Leaving the lesson must not lose what was typed.
      if (unsaved.current) {
        api.saveLessonNote(courseId, lesson.id, unsaved.current).catch((err) => window.alert(`Your notes were not saved: ${message(err)}`));
      }
    };
  }, [courseId, lesson.id]);

  const text = draft ?? note?.body ?? lessonAsText(lesson);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      setNote(await api.saveLessonNote(courseId, lesson.id, text));
      setDraft(null);
      setEditing(false);
    } catch (err) {
      setSaveError(message(err));
    } finally {
      setSaving(false);
    }
  };

  const writing = editing || !note;
  return (
    <section hidden={hidden} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-hand text-3xl text-ink-purple"><span className="marker">My notes</span></h2>
        {loaded && writing && note && (
          <button type="button" className="btn-quiet" disabled={saving} onClick={() => { setDraft(null); setSaveError(null); setEditing(false); }}>Cancel</button>
        )}
        {loaded && (writing ? (
          <button type="button" className="btn-primary" disabled={saving || !text.trim()} onClick={save}><Save size={18} aria-hidden /> {saving ? "Saving…" : "Save"}</button>
        ) : (
          <button type="button" className="btn-quiet" onClick={() => setEditing(true)}><Pencil size={18} aria-hidden /> Edit</button>
        ))}
      </div>
      {loadError && <ErrorNote message={`Your notes could not be opened: ${loadError}`} onRetry={load} />}
      {saveError && <ErrorNote message={`Not saved: ${saveError}`} />}
      {!loaded && !loadError && <p role="status" className="text-muted">Opening your notes…</p>}
      {loaded && writing && (
        <>
          <p id="note-help" className="text-sm text-muted">Change anything and add your own. Start a line with # for a heading or - for a bullet.</p>
          <textarea aria-label="My notes" aria-describedby="note-help" autoFocus readOnly={saving} maxLength={MAX_NOTE} value={text} onChange={(e) => setDraft(e.target.value)}
            className="field min-h-[60vh] py-3 text-lg leading-relaxed" />
        </>
      )}
      {loaded && note && !writing && (
        <>
          <p role="status" className="text-sm text-muted">{savedOn(note)}</p>
          <NoteBody note={note} />
        </>
      )}
    </section>
  );
};

/** Every note the student saved in this course. */
export const SavedNotes: React.FC<{ courseId: number; onOpenLesson: (itemId: number, taskId: string) => void }> = ({ courseId, onOpenLesson }) => {
  const [notes, setNotes] = useState<LessonNote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<LessonNote | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api.getLessonNotes(courseId).then(setNotes, (err) => setError(message(err)));
  }, [courseId]);
  useEffect(load, [load]);

  const remove = async (note: LessonNote) => {
    setDeleteError(null);
    try {
      await api.deleteLessonNote(courseId, note.id);
      setNotes((all) => all.filter((n) => n.id !== note.id));
      setDeleting(null);
    } catch (err) {
      setDeleteError(message(err));
    }
  };

  if (error) return <ErrorNote message={`Your lesson notes could not be opened: ${error}`} onRetry={load} />;
  if (!notes.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-lg">My lesson notes</h2>
      {notes.map((note) => (
        <details key={note.id} className="card-panel">
          <summary className="min-h-[44px] cursor-pointer px-4 py-3">
            <span className="font-bold text-heading">{note.title}</span> <span className="block text-sm text-muted">{savedOn(note)}</span>
          </summary>
          <div className="space-y-4 border-t border-line p-4">
            <NoteBody note={note} />
            <div className="flex flex-wrap gap-2">
              {note.item_id !== null && note.task_id !== null && (
                <button type="button" className="btn-quiet" onClick={() => onOpenLesson(note.item_id!, note.task_id!)}>Open lesson</button>
              )}
              <button type="button" className="btn text-error" onClick={() => { setDeleteError(null); setDeleting(note); }}><Trash2 size={18} aria-hidden /> Delete</button>
            </div>
          </div>
        </details>
      ))}
      {deleting && (
        <Dialog label="Delete this note" onClose={() => setDeleting(null)}>
          <div className="space-y-4">
            <p>Delete your notes for <b>{deleting.title}</b>? This cannot be undone.</p>
            {deleteError && <ErrorNote message={`Not deleted: ${deleteError}`} />}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-quiet" onClick={() => setDeleting(null)}>Keep it</button>
              <button type="button" className="btn bg-error text-surface" onClick={() => remove(deleting)}>Delete</button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
};
