import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, CheckCircle2, ChevronLeft, Code2, Copy, ExternalLink, Eye, Lightbulb, Pause,
  Play, RefreshCw, Send, Video, Volume2, XCircle,
  Maximize2, Pencil,
} from "lucide-react";
import { renderMarkdownContent } from "./buddy/CompanionChat";
import { MASCOT_NAME } from "../brand";
import { listSources, sectionSources } from "../citations";
import { api, ApiError } from "../services/api";
import { speechService, useMuted, useSpeechRecognition } from "../services/voice";
import type { BuddyState, QuizEvent } from "../buddy/types";
import { useActiveReminder } from "../hooks/useActiveReminder";
import { Tutor } from "./tutor/Tutor";
import { CameraMonitor } from "./buddy/CameraMonitor";
import { FlashcardsView } from "./FlashcardsView";
import { LessonNotes } from "./LessonNotes";
import { QuizView } from "./QuizView";
import { Dialog, ErrorNote } from "./ui";
import { MicButton, MuteButton, VoiceStatus } from "./VoiceInput";
import {
  Course,
  Lesson,
  LessonProgress,
  LessonProgressUpdateRequest,
  RoadmapItem,
  SourceReference,
} from "../types";

interface LessonViewProps {
  course: Course;
  roadmapItem: RoadmapItem;
  taskId: string;
  onBackToRoadmap: () => void;
  onLessonCompleted?: () => void;
  /** The study buddy's state, so the tutor here reacts to it. */
  buddyState?: BuddyState;
  /** Pomodoro or break countdown, e.g. "Study 24:10". */
  timer?: string;
  nextLesson?: { title: string; open: () => void };
  /** Tells the study buddy about answers in the topic quiz. */
  onQuizEvent?: (event: QuizEvent) => void;
}

type Panel = "lesson" | "notes" | "quiz" | "flashcards" | "resources" | "videos" | "exercises" | "reflection";

const QUICK_PROMPTS = [
  "Explain this like I'm a beginner",
  "Give me a real-world example",
  "Walk me through this step by step",
  "What is the most common mistake here?",
  "Summarize the key takeaway",
];

const MIN_TUTOR = 22;
const MAX_TUTOR = 60;

export const LessonView: React.FC<LessonViewProps> = ({
  course,
  roadmapItem,
  taskId,
  onBackToRoadmap,
  onLessonCompleted,
  buddyState = "studying",
  timer,
  nextLesson,
  onQuizEvent,
}) => {
  const reminder = useActiveReminder()?.type;
  const muted = useMuted();
  const [loading, setLoading] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [progress, setProgress] = useState<LessonProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("lesson");
  const [step, setStep] = useState(0);
  const [tutorOpen, setTutorOpen] = useState(true); // false = full-screen study, tutor floating
  const [tutorWidth, setTutorWidth] = useState(40); // % of the lesson area
  const resizeTutor = (percent: number) => setTutorWidth(Math.round(Math.min(MAX_TUTOR, Math.max(MIN_TUTOR, percent))));
  const [talking, setTalking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const newest = useRef<HTMLElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLDivElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);

  // In-flight request guards to prevent duplicate concurrent calls
  const loadingTaskRef = useRef<string | null>(null);
  const generatingTaskRef = useRef<string | null>(null);

  // Exercise state: revealed hints and solutions
  const [revealedHints, setRevealedHints] = useState<Record<string, number>>({});
  const [revealedSolutions, setRevealedSolutions] = useState<Record<string, boolean>>({});

  // Quiz state: selected options & submitted answers
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizSubmitted, setQuizSubmitted] = useState<boolean>(false);

  // Reflection state
  const [reflectionText, setReflectionText] = useState<string>("");
  const [savingReflection, setSavingReflection] = useState<boolean>(false);

  // Tutor chat inside lesson
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "user" | "assistant"; content: string; sources?: SourceReference[] }>
  >([]);
  const [chatInput, setChatInput] = useState<string>("");
  const [chatLoading, setChatLoading] = useState<boolean>(false);
  const voice = useSpeechRecognition();
  const { transcript, stopListening, resetTranscript } = voice;
  // Spoken words fill the box; the student still presses send.
  useEffect(() => {
    if (transcript) setChatInput(transcript);
  }, [transcript]);

  // Active video embed modal
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);

  // Copied code feedback
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);

  const task = roadmapItem.tasks.find((t) => t.id === taskId);
  const taskTitle = task?.task || roadmapItem.title;

  const loadLessonData = useCallback(async () => {
    // Guard against simultaneous duplicate loads for this task
    if (loadingTaskRef.current === taskId || generatingTaskRef.current === taskId) {
      return;
    }
    loadingTaskRef.current = taskId;
    setLoading(true);
    setError(null);

    try {
      // 1. Try to fetch existing lesson
      try {
        const lessonRes = await api.getLesson(course.id, roadmapItem.id, taskId);
        setLesson(lessonRes);
        const progressRes = await api.getLessonProgress(course.id, roadmapItem.id, taskId);
        setProgress(progressRes);
        setReflectionText(progressRes.reflection || "");
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          // Auto-generate on first open if not already generating
          if (generatingTaskRef.current === taskId) {
            return;
          }
          generatingTaskRef.current = taskId;
          setGenerating(true);
          try {
            const generatedRes = await api.generateLesson(course.id, roadmapItem.id, taskId, false);
            setLesson(generatedRes);
            const progressRes = await api.getLessonProgress(course.id, roadmapItem.id, taskId);
            setProgress(progressRes);
          } finally {
            generatingTaskRef.current = null;
            setGenerating(false);
          }
        } else {
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to load study lesson. Please try again.");
      }
    } finally {
      loadingTaskRef.current = null;
      setLoading(false);
      setGenerating(false);
    }
  }, [course.id, roadmapItem.id, taskId]);

  useEffect(() => {
    loadLessonData();
  }, [loadLessonData]);

  const handleRegenerateLesson = async () => {
    if (generatingTaskRef.current === taskId) {
      return;
    }
    generatingTaskRef.current = taskId;
    setGenerating(true);
    setError(null);
    try {
      const regenerated = await api.generateLesson(course.id, roadmapItem.id, taskId, true);
      setLesson(regenerated);
      const progressRes = await api.getLessonProgress(course.id, roadmapItem.id, taskId);
      setProgress(progressRes);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to regenerate lesson notes.");
      }
    } finally {
      generatingTaskRef.current = null;
      setGenerating(false);
    }
  };

  const saveProgress = async (change: LessonProgressUpdateRequest): Promise<boolean> => {
    setSaveError(null);
    try {
      setProgress(await api.updateLessonProgress(course.id, roadmapItem.id, taskId, change));
      return true;
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Please check your connection.");
      return false;
    }
  };

  const handleToggleSectionComplete = async (sectionId: string) => {
    if (!progress) return;
    const isCompleted = progress.sections_completed.includes(sectionId);
    await saveProgress({
      section_id: sectionId,
      section_completed: !isCompleted,
    });
  };

  const handleRevealHint = (exerciseId: string, totalHints: number) => {
    setRevealedHints((prev) => {
      const current = prev[exerciseId] || 0;
      return { ...prev, [exerciseId]: Math.min(current + 1, totalHints) };
    });
  };

  const handleToggleSolution = (exerciseId: string) => {
    setRevealedSolutions((prev) => ({ ...prev, [exerciseId]: !prev[exerciseId] }));
  };

  const handleMarkExerciseComplete = async (exerciseId: string) => {
    await saveProgress({
      exercise_id: exerciseId,
      exercise_attempt: { solved: true, answer: "Solved by student" },
    });
  };

  const handleSelectQuizOption = (questionId: string, option: string) => {
    if (quizSubmitted) return;
    setQuizAnswers((prev) => ({ ...prev, [questionId]: option }));
  };

  const handleSubmitQuiz = async () => {
    if (!lesson) return;
    const questions = lesson.content.self_check_questions || [];
    let correctCount = 0;
    for (const q of questions) {
      if (quizAnswers[q.id] === q.answer) {
        correctCount += 1;
      }
    }
    const score = questions.length > 0 ? (correctCount / questions.length) * 100 : 0;
    setQuizSubmitted(true);

    await saveProgress({
      quiz_score: score,
      quiz_completed: true,
    });
  };

  const handleSaveReflection = async () => {
    setSavingReflection(true);
    await saveProgress({ reflection: reflectionText });
    setSavingReflection(false);
  };

  const handleToggleLessonComplete = async () => {
    if (!progress) return;
    const newStatus = !progress.completed;
    const saved = await saveProgress({ completed: newStatus });
    if (saved && newStatus && onLessonCompleted) {
      onLessonCompleted();
    }
  };

  const handleSendTutorChat = async (presetPrompt?: string) => {
    const textToSend = (presetPrompt || chatInput).trim();
    if (!textToSend || chatLoading) return;
    stopListening();
    resetTranscript();

    setChatMessages((prev) => [...prev, { role: "user", content: textToSend }]);
    if (!presetPrompt) setChatInput("");
    setChatLoading(true);
    setChatError(null);
    setPanel("lesson");

    try {
      const replyRes = await api.sendLessonChatMessage(course.id, roadmapItem.id, taskId, {
        message: textToSend,
        history: chatMessages.slice(-6).map(({ role, content }) => ({ role, content: content.slice(0, 600) })),
        current_section_title: sections[step - 1]?.title,
      });
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: replyRes.clean_answer || replyRes.reply,
          sources: replyRes.sources,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : "The question could not be sent. Check your connection.");
    } finally {
      setChatLoading(false);
    }
  };

  const handleCopyCode = (code: string, id: string) => {
    navigator.clipboard.writeText(code);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  // Calculate completion percentage
  const totalSections = lesson?.content.sections?.length || 1;
  const completedSectionsCount = progress?.sections_completed?.length || 0;
  const sectionPercent = Math.min(100, Math.round((completedSectionsCount / totalSections) * 60));
  const exercisePercent = (progress?.exercises_completed && Object.keys(progress.exercises_completed).length > 0) ? 20 : 0;
  const quizPercent = progress?.quiz_completed ? 20 : 0;
  const overallPercent = progress?.completed ? 100 : sectionPercent + exercisePercent + quizPercent;

  const content = lesson?.content;
  const sections = content?.sections ?? [];
  const examplesStep = content?.worked_examples.length ? sections.length + 1 : -1;
  const last = sections.length + (examplesStep > 0 ? 2 : 1); // intro, sections, examples, summary + check
  const ready = !loading && !generating && !!lesson;
  const questions = content?.self_check_questions ?? [];
  const answer = !quizSubmitted ? null : questions.every((q) => quizAnswers[q.id] === q.answer) ? "correct" : "wrong";
  const tutor = { state: buddyState, isTalking: talking, busy: generating || chatLoading, answer, reminder } as const;

  const stopReading = () => {
    speechService.cancel();
    setTalking(false);
    setPaused(false);
  };
  const readAloud = () => {
    if (!content) return;
    stopReading();
    const section = sections[step - 1];
    const text = step === 0 ? content.introduction
      : section ? `${section.title}. ${section.content}`
      : step === examplesStep ? content.worked_examples.map((e) => `${e.problem} ${e.step_by_step_solution.join(" ")}`).join(" ")
      : content.summary;
    setTalking(true);
    speechService.speak(text, { onEnd: () => setTalking(false), onError: () => setTalking(false) });
  };
  const togglePause = () => {
    if (paused) speechService.resume();
    else speechService.pause();
    setPaused(!paused);
  };
  const goTo = (next: number) => {
    stopReading();
    setStep(next);
  };

  useEffect(() => () => speechService.cancel(), []);
  useEffect(() => {
    setStep(0);
    setPanel("lesson");
    setQuizAnswers({});
    setQuizSubmitted(false);
    setChatMessages([]);
  }, [taskId]);
  useEffect(() => {
    if (step) newest.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [step]);
  // Focusing the result scrolls it into view and has screen readers read it.
  useEffect(() => {
    if (quizSubmitted) feedback.current?.focus();
  }, [quizSubmitted]);
  useEffect(() => {
    if (chatMessages.length || chatError) chatEnd.current?.scrollIntoView?.({ block: "nearest" });
  }, [chatMessages, chatError]);

  const completed = !!progress?.completed;
  const finish = async () => {
    stopReading();
    await handleToggleLessonComplete();
    done.current?.focus();
  };

  const camera = <><MuteButton /><CameraMonitor /></>;
  const controls = ready && (
    <>
      <button type="button" className="btn-quiet" onClick={readAloud} disabled={muted} title={muted ? "Unmute her voice first" : undefined}><Volume2 size={20} aria-hidden /> <span className={talking ? "max-sm:sr-only" : ""}>Read aloud</span></button>
      {talking && (
        <button type="button" className="btn-quiet" onClick={togglePause}>
          {paused ? <Play size={20} aria-hidden /> : <Pause size={20} aria-hidden />} <span>{paused ? "Resume" : "Pause"}</span>
        </button>
      )}
    </>
  );

  return (
    <div className="flex h-[calc(100dvh-4.1rem)] flex-col bg-surface text-body">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-1 sm:py-2">
        <button type="button" className="btn text-secondary" onClick={onBackToRoadmap} aria-label="Back to study plan">
          <ArrowLeft size={20} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg">{lesson?.title || taskTitle}</h1>
          <p className="truncate text-sm text-muted">
            Day {roadmapItem.day} · {roadmapItem.topic_name} · about {task?.estimated_minutes || 30} min · {overallPercent}% done
          </p>
        </div>
        {!tutorOpen && camera}
        {timer && <span className="rounded-full bg-subtle px-3 py-1 text-sm font-bold text-heading">{timer}</span>}
        {ready && panel === "lesson" && (
          <div className="flex w-full items-center gap-1 md:w-56" role="progressbar" aria-label="Lesson progress" aria-valuemin={1} aria-valuemax={last + 1} aria-valuenow={step + 1} aria-valuetext={`Step ${step + 1} of ${last + 1}`}>
            {Array.from({ length: last + 1 }, (_, i) => <span key={i} className={`h-2 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-subtle"}`} />)}
          </div>
        )}
      </header>

      <nav aria-label="Lesson parts" className="flex shrink-0 items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-line px-3 sm:py-1 [&>button]:shrink-0 [&>button]:-outline-offset-2">
        {([
          ["lesson", "Lesson", 0],
          ["notes", "My notes", 0],
          ["quiz", "Topic quiz", 0],
          ["flashcards", "Topic flashcards", 0],
          ["exercises", "Practice Exercises", content?.exercises.length],
          ["resources", "Web Docs", lesson?.web_resources.length],
          ["videos", "Video Tutorials", lesson?.youtube_resources.length],
          ["reflection", "Reflection", 0],
        ] as const).map(([key, label, count]) => (
          <button key={key} type="button" aria-current={panel === key ? "page" : undefined} onClick={() => setPanel(key)}
            className={`btn px-3 text-sm ${panel === key ? "bg-primary-light text-primary-hover dark:text-primary" : "text-muted hover:bg-subtle"}`}>
            {label}{count ? ` (${count})` : ""}
          </button>
        ))}
        <button type="button" className="btn ml-auto px-3 text-sm text-muted hover:bg-subtle" onClick={handleRegenerateLesson} disabled={generating} title="Write these notes again">
          <RefreshCw size={16} aria-hidden className={generating ? "animate-spin" : ""} /> {generating ? "Regenerating..." : "Regenerate Notes"}
        </button>
      </nav>

      <div className="relative flex min-h-0 flex-1 flex-col landscape:md:flex-row">
        <div className={`${tutorOpen ? "flex" : "hidden"} items-center gap-2 border-b border-line bg-tutor-stage px-3 py-0.5 landscape:md:hidden`}>
          <Tutor {...tutor} size="head" announce className="h-11 w-11 sm:h-14 sm:w-14" />
          <div className="ml-auto flex gap-2">
            {controls}
            <button type="button" className="btn-quiet px-3" onClick={() => setTutorOpen(false)}>
              <Maximize2 size={20} aria-hidden /> <span className="max-sm:sr-only">Full screen study</span>
            </button>
            {camera}
          </div>
        </div>
        {tutorOpen ? (
          <aside className="stage relative hidden shrink-0 overflow-hidden bg-tutor-stage landscape:md:block" style={{ width: `${tutorWidth}%` }} aria-label={MASCOT_NAME}>
            <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 p-3">
              <button type="button" className="btn-quiet" onClick={() => setTutorOpen(false)}>
                <ChevronLeft size={20} aria-hidden /> <span>Full screen study</span>
              </button>
              {controls}
              {camera}
            </div>
            <div className="stage-figure"><Tutor {...tutor} size="stage" announce beat={step} onTap={() => {}} ariaLabel={`Say hi to ${MASCOT_NAME}`} /></div>
            {talking && <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-surface px-3 py-1 text-sm font-bold text-heading shadow-2" aria-hidden="true">Speaking…</span>}
          </aside>
        ) : null}
        {tutorOpen && (
          // Drag the line between the teacher and the board (or use the arrow keys).
          <div
            role="separator" aria-orientation="vertical" aria-label="Resize teacher panel" tabIndex={0}
            aria-valuemin={MIN_TUTOR} aria-valuemax={MAX_TUTOR} aria-valuenow={tutorWidth}
            className="group relative z-20 hidden w-2 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-line hover:bg-primary landscape:md:flex"
            onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const box = e.currentTarget.parentElement!.getBoundingClientRect();
              resizeTutor(((e.clientX - box.left) / box.width) * 100);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              resizeTutor(tutorWidth + (e.key === "ArrowLeft" ? -3 : 3));
            }}
          >
            {/* Wider than it looks, so it is easy to grab. */}
            <span aria-hidden="true" className="absolute inset-y-0 -inset-x-3" />
            <span aria-hidden="true" className="h-10 w-1 rounded-full bg-control-border group-hover:bg-on-primary" />
          </div>
        )}

        {/* Reading column: the board, with its ask box and buttons lined up under the text. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="relative flex min-h-0 flex-1 flex-col">
        <main className={`min-h-0 min-w-0 flex-1 overflow-y-auto ${panel === "lesson" || panel === "notes" ? "board" : ""}`}>
          <div className={`mx-auto max-w-3xl space-y-4 px-4 py-3 md:p-8 ${tutorOpen ? "" : "pb-40 md:pb-48 md:max-xl:pr-48"}`}>
            {(loading || generating) && (
              <div role="status" className="space-y-3">
                <p className="font-bold text-heading">{generating ? "Generating Grounded Study Lesson..." : "Loading Lesson..."}</p>
                <p className="text-muted">This can take a while: your notes are read and the lesson is written step by step.</p>
                <div className="h-4 w-3/4 animate-pulse rounded bg-subtle" /><div className="h-4 w-1/2 animate-pulse rounded bg-subtle" />
              </div>
            )}
            {error && !loading && <ErrorNote message={error} onRetry={loadLessonData} retryLabel="Retry" />}
            {saveError && <ErrorNote message={`Not saved: ${saveError}`} />}

            {/* Stays mounted, so typed notes survive a look at the other parts. */}
            {lesson && <LessonNotes key={lesson.id} courseId={course.id} lesson={lesson} hidden={!ready || panel !== "notes"} />}

            {ready && content && panel === "lesson" && (
              <div className="space-y-6 text-lg leading-relaxed text-heading">
                <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-hand text-3xl text-ink-purple"><span className="marker">Today's idea</span></h2>
                    <button type="button" className="btn-quiet text-base" onClick={() => setPanel("notes")}><Pencil size={18} aria-hidden /> Edit notes</button>
                  </div>
                  <p>{content.introduction}</p>
                  {!!roadmapItem.learning_objectives?.length && (
                    <ul className="list-disc pl-6 text-base">{roadmapItem.learning_objectives.map((o) => <li key={o}>{o}</li>)}</ul>
                  )}
                  {!!content.prerequisites.length && <p className="text-base text-muted">Before you start: {content.prerequisites.join(", ")}</p>}
                  <ol className="list-decimal pl-6 font-hand text-xl">{sections.map((x) => <li key={x.id}>{x.title}</li>)}</ol>
                  {!!content.key_terms.length && (
                    <dl className="remember space-y-1 text-base">
                      {content.key_terms.map((k) => (
                        <div key={k.term}><dt className="inline font-hand text-xl text-ink-purple">{k.term}</dt> <dd className="inline">{k.definition}</dd></div>
                      ))}
                    </dl>
                  )}
                </section>

                {sections.slice(0, step).map((section, idx) => {
                  const isDone = progress?.sections_completed?.includes(section.id);
                  return (
                    <section key={section.id || idx} ref={idx === step - 1 ? newest : undefined} className="scroll-mt-2 space-y-3 pt-2">
                      <h3 className="font-hand text-2xl text-ink-blue"><span className="marker">{idx + 1}. {section.title}</span></h3>
                      <p className="whitespace-pre-line">{section.content}</p>
                      {section.code_snippet && (
                        <div className="overflow-hidden rounded border border-line bg-codeblock">
                          <div className="flex justify-end">
                            <button type="button" className="btn px-3 text-sm text-muted" onClick={() => handleCopyCode(section.code_snippet!, section.id)}>
                              <Copy size={16} aria-hidden /> {copiedIndex === section.id ? "Copied!" : "Copy"}
                            </button>
                          </div>
                          <pre className="overflow-x-auto px-3 pb-3 font-mono text-base">{section.code_snippet}</pre>
                        </div>
                      )}
                      {!!section.key_concepts?.length && <p className="remember font-hand text-xl text-ink-purple">Remember: {section.key_concepts.join(", ")}</p>}
                      <div className="flex flex-wrap items-center gap-3">
                        {!!section.source_citations?.length && <span className="text-sm font-bold text-ink-blue">{sectionSources(section.source_citations, lesson.sources)}</span>}
                        <button type="button" className="btn-quiet ml-auto text-sm" aria-pressed={isDone} onClick={() => handleToggleSectionComplete(section.id)}>
                          <CheckCircle2 size={18} aria-hidden className={isDone ? "text-success" : ""} /> <span>{isDone ? "Read" : "Mark as Read"}</span>
                        </button>
                      </div>
                    </section>
                  );
                })}

                {examplesStep > 0 && step >= examplesStep && (
                  <section ref={step === examplesStep ? newest : undefined} className="scroll-mt-2 space-y-4 pt-2">
                    <h3 className="font-hand text-2xl text-ink-blue"><span className="marker">Worked examples</span></h3>
                    {content.worked_examples.map((example, idx) => (
                      <div key={idx} className="space-y-2 rounded border border-line bg-surface p-4">
                        <p className="font-bold">{example.problem}</p>
                        <ol className="list-decimal space-y-1 pl-6">{example.step_by_step_solution.map((x, i) => <li key={i}>{x}</li>)}</ol>
                        <p className="text-base text-muted">Why this works: {example.explanation}</p>
                      </div>
                    ))}
                  </section>
                )}

                {step === last && (
                  <section ref={newest} className="scroll-mt-2 space-y-4 pt-2">
                    <h3 className="font-hand text-2xl text-ink-blue"><span className="marker">Summary</span></h3>
                    <p>{content.summary}</p>
                    <ul className="list-disc pl-6 font-hand text-xl">{content.takeaways.map((t) => <li key={t}>{t}</li>)}</ul>
                    {content.misconceptions.map((m, idx) => (
                      <div key={idx} className="space-y-1 rounded border border-line bg-surface p-4 text-base">
                        <p className="flex gap-2 text-error"><XCircle size={20} aria-hidden className="shrink-0" /> <span><b>Misconception:</b> {m.misconception}</span></p>
                        <p className="flex gap-2 text-success"><CheckCircle2 size={20} aria-hidden className="shrink-0" /> <span><b>Correction:</b> {m.correction}</span></p>
                        <p className="text-muted">{m.explanation}</p>
                      </div>
                    ))}
                    {!!lesson.sources?.length && (
                      <p className="text-sm text-muted">From your documents: {listSources(lesson.sources)}</p>
                    )}

                    {!!questions.length && (
                      <div className="space-y-4 text-base">
                        <h3 className="font-hand text-2xl text-ink-blue"><span className="marker">Check yourself</span></h3>
                        {typeof progress?.quiz_score === "number" && <p className="font-bold">Score: {Math.round(progress.quiz_score)}%</p>}
                        {questions.map((q, idx) => (
                          <fieldset key={q.id || idx} className="space-y-2 rounded border border-control-border bg-surface p-4">
                            <legend className="px-2 font-extrabold">{idx + 1}. {q.question}</legend>
                            {q.options.map((opt) => {
                              const picked = quizAnswers[q.id] === opt;
                              const right = quizSubmitted && opt === q.answer;
                              const wrong = quizSubmitted && picked && opt !== q.answer;
                              return (
                                <button key={opt} type="button" aria-pressed={picked} onClick={() => handleSelectQuizOption(q.id, opt)}
                                  className={`flex w-full items-center justify-between gap-3 rounded-sm border p-3 text-left ${right ? "border-success bg-success-tint" : wrong ? "border-error bg-error-tint" : picked ? "border-2 border-primary" : "border-control-border"}`}>
                                  <span>{opt}</span>
                                  {right && <span className="flex items-center gap-1 font-bold text-success"><CheckCircle2 size={20} aria-hidden /> Correct answer</span>}
                                  {wrong && <span className="flex items-center gap-1 font-bold text-error"><XCircle size={20} aria-hidden /> Your answer</span>}
                                </button>
                              );
                            })}
                            {quizSubmitted && (
                              <p className="scroll-mb-4"><b>{quizAnswers[q.id] === q.answer ? "Correct!" : "Not quite."}</b> {q.explanation}</p>
                            )}
                          </fieldset>
                        ))}
                        <div ref={feedback} tabIndex={-1} className="relative scroll-mb-4">
                          {answer === "correct" && Array.from({ length: 14 }, (_, i) => (
                            <span key={i} aria-hidden="true" className={`confetti ${["bg-primary", "bg-success", "bg-ink-blue", "bg-ink-purple"][i % 4]}`}
                              style={{ "--x": `${(i - 6.5) * 22}px`, "--y": `${-60 - (i % 3) * 30}px` } as React.CSSProperties} />
                          ))}
                          {!quizSubmitted ? (
                            <button type="button" className="btn-quiet w-full" onClick={handleSubmitQuiz} disabled={!Object.keys(quizAnswers).length}>Submit Knowledge Check</button>
                          ) : (
                            <button type="button" className="btn-quiet w-full" onClick={() => { setQuizSubmitted(false); setQuizAnswers({}); }}>Retry Knowledge Check</button>
                          )}
                        </div>
                      </div>
                    )}

                    {completed && (
                      <div ref={done} tabIndex={-1} className="remember space-y-2 text-base">
                        <p className="font-extrabold">Lesson complete. Your study plan is updated; topic mastery comes from quizzes.</p>
                        <div className="flex flex-wrap gap-2">
                          {nextLesson ? (
                            <button type="button" className="btn-primary" onClick={nextLesson.open}>Next lesson: {nextLesson.title} <ArrowRight size={20} aria-hidden /></button>
                          ) : (
                            <button type="button" className="btn-primary" onClick={onBackToRoadmap}>Back to study plan</button>
                          )}
                          <button type="button" className="btn-quiet" onClick={handleToggleLessonComplete}>Mark as not complete</button>
                        </div>
                      </div>
                    )}
                  </section>
                )}

                <div ref={chatEnd} className="space-y-3 text-base">
                  {chatMessages.map((msg, idx) => (
                    <div key={idx} className={`rounded p-3 ${msg.role === "user" ? "ml-8 bg-primary-light" : "mr-8 border border-line bg-surface"}`}>
                      <p className="text-sm font-bold text-muted">{msg.role === "user" ? "You" : MASCOT_NAME}</p>
                      {msg.role === "user" ? <p className="whitespace-pre-line">{msg.content}</p> : renderMarkdownContent(msg.content, msg.sources)}
                      {!!msg.sources?.length && (
                        <p className="mt-2 border-t border-line pt-2 text-sm text-ink-blue">Grounded in: {listSources(msg.sources)}</p>
                      )}
                    </div>
                  ))}
                  {chatLoading && <p role="status" className="text-muted">{MASCOT_NAME} is thinking...</p>}
                  {chatError && <ErrorNote message={chatError} />}
                  <div role="group" aria-label="Suggested questions" className="space-y-2">
                    <p className="font-bold text-secondary">Suggested questions</p>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_PROMPTS.map((q) => <button key={q} type="button" className="btn-quiet text-sm" disabled={chatLoading} onClick={() => handleSendTutorChat(q)}>{q}</button>)}
                    </div>
                  </div>
                </div>
              </div>
            )}

      {/* A plan can outlive its topic (topics extracted again); 0 matches none, and both screens say so. */}
      {ready && panel === "quiz" && <QuizView courseId={course.id} topicId={roadmapItem.topic_id ?? 0} onQuizEvent={onQuizEvent} />}
      {ready && panel === "flashcards" && <FlashcardsView courseId={course.id} topicId={roadmapItem.topic_id ?? 0} onNavigateToQuiz={() => setPanel("quiz")} />}

      {/* Tab 3: Curated Web Resources */}
      {ready && lesson && panel === "resources" && (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            {lesson.web_resources.length > 0
              ? "Web search results for this lesson. Check that a page is right for you before you rely on it."
              : "The web search found nothing for this lesson. Your notes and exercises are complete without it."}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {lesson.web_resources.map((res, idx) => (
              <div
                key={idx}
                className="bg-surface rounded-2xl p-5 border border-line hover:border-primary/40 transition flex flex-col justify-between space-y-4 shadow-sm"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold px-2 py-0.5 rounded-md bg-primary-light text-primary border border-primary/25">
                      {res.domain}
                    </span>
                    <span className="text-sm text-muted font-semibold">
                      {res.level}
                    </span>
                  </div>

                  <h3 className="text-sm font-bold text-heading line-clamp-2">{res.title}</h3>

                  <p className="text-sm text-body leading-relaxed line-clamp-3">
                    {res.snippet}
                  </p>
                </div>

                <div className="space-y-3 pt-3 border-t border-line">
                  <div className="text-sm text-muted">
                    <span className="text-primary font-semibold">Objective: </span>
                    <span>{res.learning_objective}</span>
                  </div>

                  <a
                    href={res.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 w-full py-2 rounded-xl text-sm font-bold bg-subtle border border-line hover:border-primary text-heading transition"
                  >
                    <span>Read Documentation</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: YouTube Video Tutorials */}
      {ready && lesson && panel === "videos" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-sm text-muted">
              YouTube search results for this lesson.
            </p>
            <a
              href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                `${roadmapItem.topic_name} ${taskTitle} tutorial`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold text-primary hover:underline flex items-center gap-1"
            >
              <span>Search YouTube Directly</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {lesson.youtube_resources.length === 0 ? (
            <div className="bg-surface p-8 rounded-2xl border border-line text-center space-y-3 shadow-sm">
              <Video className="w-8 h-8 text-muted mx-auto" />
              <p className="font-bold text-heading">No videos were found for this lesson.</p>
              <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                  `${roadmapItem.topic_name} ${taskTitle} tutorial`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold bg-primary text-on-primary hover:bg-primary-hover transition"
              >
                <span>Find Tutorials on YouTube</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {lesson.youtube_resources.map((video, idx) => (
                <div
                  key={idx}
                  className="bg-surface rounded-2xl overflow-hidden border border-line hover:border-primary/40 transition flex flex-col justify-between shadow-sm"
                >
                  <div className="relative">
                    <img
                      src={video.thumbnail_url}
                      alt={video.title}
                      className="w-full h-40 object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-80 group-hover:opacity-100 transition">
                      <div className="w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                        <Play className="w-5 h-5 ml-0.5 fill-current" />
                      </div>
                    </div>
                    <span className="absolute bottom-2 right-2 text-sm font-bold px-2 py-0.5 rounded bg-black/80 text-white">
                      {video.duration}
                    </span>
                  </div>

                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-muted">{video.channel_name}</p>
                      <h3 className="text-base font-bold text-heading line-clamp-2">
                        {video.title}
                      </h3>
                      <p className="text-sm text-muted line-clamp-2">
                        {video.relevance_reason}
                      </p>
                    </div>

                    <button
                      onClick={() => setActiveVideoId(video.video_id)}
                      className="w-full py-1.5 rounded-xl text-sm font-bold bg-subtle border border-line hover:border-primary text-heading transition mt-2"
                    >
                      Watch Tutorial
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeVideoId && (
            <Dialog label="Video tutorial" onClose={() => setActiveVideoId(null)} className="max-w-4xl">
              <div className="mb-3 flex justify-end">
                <button type="button" className="btn-quiet" onClick={() => setActiveVideoId(null)}>Close</button>
              </div>
              <div className="aspect-video overflow-hidden rounded bg-black">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${activeVideoId}?autoplay=1`}
                  title="YouTube tutorial player"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              </div>
            </Dialog>
          )}
        </div>
      )}

      {/* Tab 5: Practical Practice Exercises */}
      {ready && lesson && panel === "exercises" && (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Apply your knowledge with tailored practical exercises. Reveal progressive hints as needed.
          </p>

          <div className="space-y-4">
            {lesson.content.exercises.map((exercise, idx) => {
              const currentHints = revealedHints[exercise.id] || 0;
              const showSolution = revealedSolutions[exercise.id] || false;
              const isAttempted = progress?.exercises_completed?.[exercise.id]?.solved;

              return (
                <div
                  key={exercise.id || idx}
                  className="bg-surface rounded-2xl p-6 border border-line space-y-4 shadow-sm"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-line">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Code2 className="w-4 h-4 text-primary" />
                      <h3 className="text-sm sm:text-base font-bold text-heading">
                        Exercise {idx + 1}: {exercise.exercise_type.toUpperCase()}
                      </h3>
                      <span className="text-sm px-2 py-0.5 rounded font-semibold bg-codeblock text-body border border-line">
                        {exercise.difficulty}
                      </span>
                    </div>

                    <button
                      onClick={() => handleMarkExerciseComplete(exercise.id)}
                      className={`px-3 py-1 rounded-xl text-sm font-semibold border flex items-center gap-1.5 transition ${
                        isAttempted
                          ? "bg-subtle text-secondary border-line"
                          : "bg-subtle text-body border-line hover:text-heading"
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isAttempted ? "Attempted" : "Mark as Solved"}</span>
                    </button>
                  </div>

                  <p className="text-base text-heading leading-relaxed font-medium">
                    {exercise.prompt}
                  </p>

                  {/* Progressive Hints */}
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      {currentHints < exercise.hints.length && (
                        <button
                          onClick={() => handleRevealHint(exercise.id, exercise.hints.length)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold bg-primary-light border border-primary/25 text-primary hover:opacity-90 transition"
                        >
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>Get Hint {currentHints + 1} of {exercise.hints.length}</span>
                        </button>
                      )}

                      <button
                        onClick={() => handleToggleSolution(exercise.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-semibold bg-subtle border border-line text-body hover:text-heading transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{showSolution ? "Hide Solution" : "Reveal Solution"}</span>
                      </button>
                    </div>

                    {/* Render Revealed Hints */}
                    {exercise.hints.slice(0, currentHints).map((hint, hIdx) => (
                      <div
                        key={hIdx}
                        className="p-3 rounded-xl bg-warning-light border border-warning/25 text-sm text-warning flex items-start gap-2"
                      >
                        <Lightbulb className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">Hint {hIdx + 1}: </span>
                          <span>{hint}</span>
                        </div>
                      </div>
                    ))}

                    {/* Render Solution */}
                    {showSolution && (
                      <div className="p-4 rounded-xl bg-subtle border border-line space-y-2 text-sm text-secondary">
                        <p className="font-bold">Official Solution:</p>
                        <pre className="font-mono bg-codeblock text-heading border border-line p-3 rounded-lg overflow-x-auto whitespace-pre-wrap">
                          {exercise.solution}
                        </pre>
                        <p className="text-sm opacity-90">{exercise.explanation}</p>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ready && panel === "reflection" && (
        <div className="space-y-3">
          <h2 className="text-lg">Reflection</h2>
          <label htmlFor="reflection" className="block">What was the most important idea you learned today?</label>
          <textarea id="reflection" rows={5} value={reflectionText} onChange={(e) => setReflectionText(e.target.value)} className="field py-3" />
          <button type="button" className="btn-primary" onClick={handleSaveReflection} disabled={savingReflection}>
            {savingReflection ? "Saving..." : "Save Reflection"}
          </button>
        </div>
      )}
          </div>
        </main>
        {!tutorOpen && (
          // Full screen: she floats over the board's corner; tap her to bring the panel back.
          <div className="absolute bottom-2 right-4 z-20">
            <Tutor {...tutor} size="medium" announce beat={step} className="h-28 w-28 sm:h-40 sm:w-40" onTap={() => setTutorOpen(true)} ariaLabel="Show tutor" />
          </div>
        )}
        </div>

      {ready && panel === "lesson" && (
        <footer className="border-t border-line">
          <VoiceStatus voice={voice} className="mx-auto max-w-3xl px-4 pt-1 md:px-8" />
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-4 py-2 md:px-8">
          <form onSubmit={(e) => { e.preventDefault(); handleSendTutorChat(); }} className="ask-bar order-2 md:order-1 md:w-auto md:flex-1">
            <label htmlFor="lesson-ask" className="sr-only">Ask about this lesson</label>
            {/* Reading aloud stops first, so the microphone does not hear the tutor. */}
            <MicButton voice={voice} disabled={chatLoading} onStart={stopReading} />
            <input id="lesson-ask" value={chatInput} onChange={(e) => setChatInput(e.target.value)} disabled={chatLoading}
              placeholder="Ask a question about this lesson" />
            <button type="submit" className="btn" disabled={!chatInput.trim() || chatLoading} aria-label={`Ask ${MASCOT_NAME}`}><Send size={20} aria-hidden /></button>
          </form>
          <div className="order-1 flex w-full gap-2 md:order-2 md:ml-auto md:w-auto">
            <button type="button" className="btn-quiet" disabled={step === 0} onClick={() => goTo(step - 1)}>Back</button>
            {step < last ? (
              <button type="button" className="btn-primary flex-1" onClick={() => goTo(step + 1)}>Next step <ArrowRight size={20} aria-hidden /></button>
            ) : (
              !completed && <button type="button" className="btn-primary flex-1" onClick={finish} disabled={!progress}>Finish lesson <CheckCircle2 size={20} aria-hidden /></button>
            )}
          </div>
          </div>
        </footer>
      )}
        </div>
      </div>
    </div>
  );
};
