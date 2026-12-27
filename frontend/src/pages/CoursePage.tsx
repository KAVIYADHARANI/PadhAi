import React, { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { BuddyState, QuizEvent } from "../buddy/types";
import { Buddy } from "../components/buddy/Buddy";
import { CameraMonitor } from "../components/buddy/CameraMonitor";
import { signalManager } from "../buddy/signalManager";
import { DocumentUpload } from "../components/DocumentUpload";
import { FlashcardsView } from "../components/FlashcardsView";
import { LessonView } from "../components/LessonView";
import { ProgressView } from "../components/ProgressView";
import { QuizView } from "../components/QuizView";
import { RoadmapView } from "../components/RoadmapView";
import { Course, CourseTab, RoadmapItem } from "../types";
import { api, ApiError } from "../services/api";
import { navigate, Route } from "../router";
import { ErrorNote } from "../components/ui";
import { useTutorOpen } from "../hooks/useTutorOpen";

interface CoursePageProps {
  course: Course;
  route: Extract<Route, { name: "course" | "lesson" }>;
}

export const CoursePage: React.FC<CoursePageProps> = ({ course, route }) => {
  const activeTab: CourseTab = route.name === "course" ? route.tab : "roadmap";
  const setActiveTab = (tab: CourseTab) => navigate({ name: "course", courseId: course.id, tab });
  const onBack = () => navigate({ name: "dashboard" });
  const [targetQuizTopicId, setTargetQuizTopicId] = useState<number | null>(null);
  const [lastQuizEvent, setLastQuizEvent] = useState<QuizEvent | null>(null);
  // The lesson comes from the address; the plan supplies its title and what follows.
  const [plan, setPlan] = useState<RoadmapItem[] | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const onLesson = route.name === "lesson";
  const loadPlan = useCallback(() => {
    setPlanError(null);
    api.getCourseRoadmap(course.id).then(
      (r) => setPlan(r.items),
      (err) => setPlanError(err instanceof ApiError ? err.message : "The lesson could not be opened."),
    );
  }, [course.id]);
  useEffect(() => {
    if (onLesson) loadPlan();
  }, [onLesson, loadPlan]);

  const item = route.name === "lesson" ? plan?.find((i) => i.id === route.itemId) : undefined;
  const activeLesson = route.name === "lesson" && item ? { item, taskId: route.taskId } : null;
  const openLesson = (itemId: number, taskId: string) => navigate({ name: "lesson", courseId: course.id, itemId, taskId });
  const flat = (plan ?? []).flatMap((i) => i.tasks.map((t) => ({ itemId: i.id, task: t })));
  const after = activeLesson
    ? flat.slice(flat.findIndex((f) => f.itemId === activeLesson.item.id && f.task.id === activeLesson.taskId) + 1).find((f) => !f.task.completed)
    : undefined;

  // The camera control lives with the tutor on course screens, so the camera must not outlive them.
  useEffect(() => () => signalManager.stop(), []);

  const currentLessonData = activeLesson
    ? {
        item: activeLesson.item,
        taskId: activeLesson.taskId,
        lessonTitle:
          activeLesson.item.tasks.find((t) => t.id === activeLesson.taskId)?.task ||
          activeLesson.item.title,
      }
    : null;

  const handleStartPracticeForTopic = (topicId: number) => {
    setTargetQuizTopicId(topicId);
    setActiveTab("quiz");
  };

  const handleTabChange = (tab: CourseTab) => {
    setActiveTab(tab);
  };

  // Chat chips / action results: open a tab, pre-selecting the quiz topic when given.
  const handleChatNavigate = (tab: CourseTab, opts?: { topicId?: number | null }) => {
    if (tab === "quiz" && opts?.topicId) {
      handleStartPracticeForTopic(opts.topicId);
      return;
    }
    handleTabChange(tab);
  };

  const practising = activeTab === "quiz" || activeTab === "flashcards";
  const navTabs: Array<{ id: CourseTab; label: string; active: boolean }> = [
    { id: "roadmap", label: "Today", active: activeTab === "roadmap" },
    { id: "materials", label: "Notes", active: activeTab === "materials" },
    { id: "quiz", label: "Practise", active: practising },
    { id: "progress", label: "Progress", active: activeTab === "progress" },
  ];
  const tabClass = (active: boolean) =>
    `btn shrink-0 px-4 ${active ? "bg-primary-light text-primary-hover dark:text-primary" : "text-muted hover:bg-subtle"}`;
  const [buddy, setBuddy] = useState<{ state: BuddyState; timer: string }>({ state: "studying", timer: "" });

  const [tutorOpen, setTutorOpen] = useTutorOpen();
  const [chatOpen, setChatOpen] = useState(false);
  // Wide screens keep equal room on both sides, so the page stays centred; elsewhere the last content can scroll clear of her.
  const room = chatOpen ? "pb-[90vh] sm:pb-[42rem] xl:pb-24 xl:pr-[26rem]" : tutorOpen ? "pb-96 xl:px-64 xl:pb-24" : "pb-32 xl:px-32";

  return (
    <div className={onLesson ? "" : room}>
    <div className={onLesson ? "" : "mx-auto max-w-6xl space-y-4 px-3 pt-4 sm:px-6"}>
      {!onLesson && (
        <>
          <div className="flex items-center gap-2">
            <button type="button" className="btn text-secondary" onClick={onBack} aria-label="Back to dashboard">
              <ArrowLeft size={20} aria-hidden />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-2xl">{course.name}</h1>
              <p className="text-sm text-muted">{course.level} · {course.goal_days} days · {course.hours_per_day} h a day</p>
            </div>
          </div>
          <nav aria-label="Course" className="flex flex-wrap gap-1 border-b border-line pb-2">
            {navTabs.map((tab) => (
              <button key={tab.id} type="button" aria-current={tab.active ? "page" : undefined} onClick={() => handleTabChange(tab.id)} className={tabClass(tab.active)}>
                {tab.label}
              </button>
            ))}
          </nav>
        </>
      )}

      <div>
        <div className="min-w-0 space-y-4">
          {activeTab === "materials" && (
            <>
              <h2 className="text-lg">Your notes</h2>
              <DocumentUpload courseId={course.id} onNext={() => setActiveTab("roadmap")} />
            </>
          )}

          {activeTab === "roadmap" &&
            (onLesson ? (
              activeLesson ? (
                <LessonView
                  course={course}
                  roadmapItem={activeLesson.item}
                  taskId={activeLesson.taskId}
                  onBackToRoadmap={() => setActiveTab("roadmap")}
                  nextLesson={after && { title: after.task.task, open: () => openLesson(after.itemId, after.task.id) }}
                  onLessonCompleted={loadPlan}
                  buddyState={buddy.state}
                  timer={buddy.timer}
                />
              ) : (
                <div className="space-y-3 p-4">
                  {planError || plan ? (
                    <ErrorNote message={planError ?? "That lesson is not in your study plan."} onRetry={loadPlan} />
                  ) : (
                    <p role="status" className="text-muted">Opening the lesson…</p>
                  )}
                  <button type="button" className="btn-quiet" onClick={() => setActiveTab("roadmap")}>Back to study plan</button>
                </div>
              )
            ) : (
              <RoadmapView
                course={course}
                onGoToMaterials={() => handleTabChange("materials")}
                onOpenLesson={(i, taskId) => openLesson(i.id, taskId)}
              />
            ))}

          {practising && (
            <div role="group" aria-label="Practise with" className="flex gap-1">
              <button type="button" aria-pressed={activeTab === "quiz"} onClick={() => setActiveTab("quiz")} className={tabClass(activeTab === "quiz")}>Quiz</button>
              <button type="button" aria-pressed={activeTab === "flashcards"} onClick={() => setActiveTab("flashcards")} className={tabClass(activeTab === "flashcards")}>Flashcards</button>
            </div>
          )}
          {activeTab === "quiz" && (
            <QuizView courseId={course.id} initialTopicId={targetQuizTopicId} onFlashcards={(id) => { setTargetQuizTopicId(id); setActiveTab("flashcards"); }} onViewProgress={() => setActiveTab("progress")} onQuizEvent={setLastQuizEvent} />
          )}
          {activeTab === "flashcards" && <FlashcardsView courseId={course.id} initialTopicId={targetQuizTopicId} onNavigateToQuiz={() => setActiveTab("quiz")} />}
          {activeTab === "progress" && <ProgressView courseId={course.id} onPracticeTopic={handleStartPracticeForTopic} />}
        </div>

        {/* Always mounted in the same place, so the study session and timer survive every screen. */}
        <aside className={`fixed bottom-2 right-2 z-40 flex flex-col items-center gap-1 ${tutorOpen ? "w-60 rounded-lg border border-control-border bg-surface p-2 shadow-3" : ""}`} hidden={onLesson} data-testid="buddy-panel" aria-label="Study buddy">
          <Buddy
            collapsed={!tutorOpen}
            onCollapsedChange={(collapsed) => setTutorOpen(!collapsed)}
            onChatOpenChange={setChatOpen}
            courseId={course.id}
            currentLesson={currentLessonData}
            onNavigate={handleChatNavigate}
            onNavigateToQuiz={() => setActiveTab("quiz")}
            onNavigateToFlashcards={() => setActiveTab("flashcards")}
            lastQuizEvent={lastQuizEvent}
            onStatus={(state, timer) => setBuddy({ state, timer })}
            camera={<CameraMonitor />}
          />
          {!tutorOpen && <CameraMonitor dotOnly className="pointer-events-none absolute right-4 top-2 sm:right-6" />}
        </aside>
      </div>
    </div>
    </div>
  );
};
