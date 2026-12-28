import React, { useEffect, useRef, useState } from "react";
import { QuizEvent } from "../buddy/types";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Loader2,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import { api } from "../services/api";
import { AttemptResult, QuizQuestion, Topic } from "../types";
import { PRODUCT_NAME } from "../brand";
import { ErrorNote } from "./ui";

interface QuizViewProps {
  courseId: number;
  /** One topic; without it, one question from every topic of the course. */
  topicId?: number | null;
  onViewProgress?: () => void;
  /** Opens the flashcards for one topic. */
  onFlashcards?: (topicId: number) => void;
  /** Reports quiz activity to the study companion (question start, answers, misses, streaks). */
  onQuizEvent?: (event: QuizEvent) => void;
}

export const QuizView: React.FC<QuizViewProps> = ({
  courseId,
  topicId = null,
  onViewProgress,
  onQuizEvent,
  onFlashcards,
}) => {
  // Consecutive correct / missed answers in the current quiz.
  const streakRef = useRef({ correct: 0, missed: 0 });
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(true);

  // Active Quiz State
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [noQuestionFor, setNoQuestionFor] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [currentResult, setCurrentResult] = useState<AttemptResult | null>(null);

  // Quiz Scorecard Summary
  const [quizComplete, setQuizComplete] = useState(false);
  const [history, setHistory] = useState<AttemptResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reprocessingTopics, setReprocessingTopics] = useState(false);

  const handleReprocessTopics = async () => {
    try {
      setReprocessingTopics(true);
      setError(null);
      const updated = await api.reprocessCourseTopics(courseId);
      setTopics(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to re-extract topics.");
    } finally {
      setReprocessingTopics(false);
    }
  };

  // Load course topics on mount
  useEffect(() => {
    let isMounted = true;
    async function loadTopics() {
      try {
        setLoadingTopics(true);
        setError(null);
        const data = await api.getCourseTopics(courseId);
        if (isMounted) {
          setTopics(data);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : "Failed to load course topics.");
        }
      } finally {
        if (isMounted) {
          setLoadingTopics(false);
        }
      }
    }
    loadTopics();
    return () => {
      isMounted = false;
    };
  }, [courseId]);

  const handleStartQuiz = async () => {
    try {
      setLoadingQuiz(true);
      setError(null);
      setCurrentResult(null);
      setHistory([]);
      setQuizComplete(false);
      setCurrentIndex(0);
      setSelectedOption(null);

      const res = await api.generateQuiz(courseId, topicId);
      if (res.questions.length === 0) {
        setError("No questions could be generated. Please ensure course documents are uploaded.");
        return;
      }
      setQuestions(res.questions);
      setNoQuestionFor(res.topics_without_question ?? []);
      setQuestionStartTime(Date.now());
      streakRef.current = { correct: 0, missed: 0 };
      onQuizEvent?.({ type: "question_started", timestamp: Date.now() });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to start quiz.");
    } finally {
      setLoadingQuiz(false);
    }
  };

  const handleSubmitAnswer = async () => {
    if (!selectedOption || submitting || !questions[currentIndex]) return;

    const currentQ = questions[currentIndex];
    const elapsedMs = Math.max(500, Date.now() - questionStartTime);

    try {
      setSubmitting(true);
      setError(null);
      const result = await api.submitAttempt({
        question_id: currentQ.id,
        selected_answer: selectedOption,
        time_ms: elapsedMs,
      });

      setCurrentResult(result);
      setHistory((prev) => [...prev, result]);

      if (onQuizEvent) {
        const now = Date.now();
        const topicName = topics.find((t) => t.id === currentQ.topic_id)?.name;
        onQuizEvent({ type: "answer_submitted", topic_name: topicName, timestamp: now });
        if (result.correct) {
          const streak = streakRef.current.correct + 1;
          streakRef.current = { correct: streak, missed: 0 };
          if (streak >= 3) {
            onQuizEvent({ type: "streak", streak_count: streak, topic_name: topicName, timestamp: now });
          }
        } else {
          const misses = streakRef.current.missed + 1;
          streakRef.current = { correct: 0, missed: misses };
          onQuizEvent({ type: "miss", miss_count: misses, topic_name: topicName, timestamp: now });
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit answer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleNextQuestion = () => {
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex((prev) => prev + 1);
      setSelectedOption(null);
      setCurrentResult(null);
      setQuestionStartTime(Date.now());
      onQuizEvent?.({ type: "question_started", timestamp: Date.now() });
    } else {
      setQuizComplete(true);
    }
  };

  const currentQ = questions[currentIndex];
  const topic = topics.find((t) => t.id === topicId);

  // Render 1: Loading Topics
  if (loadingTopics) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-muted space-y-3">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-xs font-medium">Loading course syllabus topics...</p>
      </div>
    );
  }

  if (error && topics.length === 0) return <ErrorNote message={error} />;

  // Render 2: No topics available yet
  if (topics.length === 0) {
    return (
      <div className="bg-surface border border-line shadow-card rounded-2xl p-8 text-center max-w-xl mx-auto space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-primary-light border border-primary/20 text-primary flex items-center justify-center mx-auto">
          <HelpCircle className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-heading">No Topics Available Yet</h3>
        <p className="text-xs text-muted leading-relaxed">
          Upload PDF textbooks or study materials in the Knowledge Base tab. {PRODUCT_NAME} will segment them
          into syllabus topics and prepare interactive practice quizzes for you.
        </p>
      </div>
    );
  }

  if (topicId !== null && !topic) {
    return <ErrorNote message="This topic is no longer in your course. Make the study plan again to get a quiz for it." />;
  }

  // Render 3: Completed Scorecard
  if (quizComplete) {
    const totalCount = history.length;
    const correctCount = history.filter((h) => h.correct).length;
    const accuracy = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const latestMastery =
      history.length > 0 ? Math.round(history[history.length - 1].new_mastery_score * 100) : 0;

    return (
      <div className="bg-surface border border-line shadow-card rounded-2xl p-8 max-w-2xl mx-auto space-y-6 text-center animate-in fade-in duration-200">
        <div className="w-16 h-16 rounded-2xl bg-primary-light border border-primary/20 text-primary flex items-center justify-center mx-auto">
          <Trophy className="w-8 h-8" />
        </div>

        <div>
          <span className="text-xs font-bold text-primary uppercase tracking-wider">
            Quiz Completed
          </span>
          <h2 className="text-2xl font-extrabold text-heading mt-1">
            {topic?.name ?? "Whole subject"}
          </h2>
        </div>

        <div className={`grid gap-4 bg-subtle ${topic ? "grid-cols-3" : "grid-cols-2"} p-4 rounded-xl border border-line`}>
          <div>
            <p className="text-xs text-muted font-semibold uppercase">Score</p>
            <p className="text-2xl font-black text-heading">
              {correctCount} / {totalCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted font-semibold uppercase">Accuracy</p>
            <p className="text-2xl font-black text-secondary">{accuracy}%</p>
          </div>
          {topic && (
            <div>
              <p className="text-xs text-muted font-semibold uppercase">Topic Mastery</p>
              <p className="text-2xl font-black text-primary">{latestMastery}%</p>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            onClick={handleStartQuiz}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-btn bg-primary hover:bg-primary-hover text-on-primary text-xs font-bold transition shadow-sm min-h-[44px]"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Practise again</span>
          </button>
          {onViewProgress && (
            <button
              onClick={onViewProgress}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-btn bg-surface hover:bg-subtle text-body text-xs font-semibold transition border border-line min-h-[44px]"
            >
              <span>View Course Mastery</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Render 4: Start card
  if (questions.length === 0) {
    return (
      <div className="bg-surface border border-line shadow-card rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto space-y-6 animate-in fade-in duration-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-light border border-primary/20 text-primary flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-heading">{topic ? `Quiz on ${topic.name}` : "Quiz on the whole subject"}</h2>
              <p className="text-sm text-muted">
                {topic ? "5 questions, only on this topic." : `One question from each of the ${topics.length} topics.`}
              </p>
            </div>
          </div>

          {!topic && (
            <button
              onClick={handleReprocessTopics}
              disabled={reprocessingTopics}
              title="Re-extract syllabus topics from uploaded documents"
              className="text-xs font-semibold text-muted hover:text-primary flex items-center gap-1.5 p-2 rounded-xl hover:bg-codeblock transition disabled:opacity-50 min-h-[44px] shrink-0"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${reprocessingTopics ? "animate-spin" : ""}`} />
              <span>Re-extract Topics</span>
            </button>
          )}
        </div>

        {!topic && topics.some((t) => t.grouping_method === "heuristic") && (
          <div
            role="status"
            data-testid="heuristic-topics-notice"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-warning-light border border-warning/25 text-xs text-body"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-warning mt-0.5" />
            <span>
              Some topics were grouped by a simple keyword rule because the AI was unavailable
              when your document was processed, so names and grouping may be rough. Use{" "}
              <strong>Re-extract Topics</strong> once an AI key is working to regroup them.
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-error-light border border-error/25 text-error text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary flex-1" onClick={handleStartQuiz} disabled={loadingQuiz}>
            {loadingQuiz ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> <span>Writing questions from your notes…</span></>
            ) : (
              <><Sparkles className="w-4 h-4" /> <span>Start quiz</span></>
            )}
          </button>
          {topic && onFlashcards && (
            <button type="button" className="btn-quiet" onClick={() => onFlashcards(topic.id)}>Flashcards for this topic</button>
          )}
        </div>
      </div>
    );
  }

  // Render 5: Active Quiz taking (one question at a time)
  return (
    <div className="bg-surface border border-line shadow-card rounded-2xl p-6 sm:p-8 max-w-3xl mx-auto space-y-6 animate-in fade-in duration-200">
      {noQuestionFor.length > 0 && <p role="status" className="text-sm text-muted">No question this time for: {noQuestionFor.join(", ")}.</p>}
      {/* Quiz Progress Header */}
      <div className="flex items-center justify-between border-b border-line pb-4">
        <div>
          <span className="text-xs font-bold text-primary uppercase tracking-wider">
            {topics.find((t) => t.id === currentQ.topic_id)?.name}
          </span>
          <h2 className="text-sm font-semibold text-heading">
            Question {currentIndex + 1} of {questions.length}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-medium px-2.5 py-0.5 rounded-pill bg-codeblock border border-line text-muted">
            Difficulty {currentQ.difficulty.toFixed(1)}x
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 p-3 rounded-xl bg-error-light border border-error/25 text-error text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Question Stem - Neutral Language */}
      <div className="bg-subtle p-5 rounded-xl border border-line">
        <p className="text-base sm:text-lg font-semibold text-heading leading-relaxed">
          {currentQ.stem}
        </p>
      </div>

      {/* Options List */}
      <div className="space-y-3">
        {currentQ.options.map((opt, optIdx) => {
          const isSelected = selectedOption === opt;
          const isSubmitted = currentResult !== null;
          const isCorrectAnswer = isSubmitted && opt === currentResult.answer;
          const isUserChoiceWrong = isSubmitted && isSelected && !currentResult.correct;

          let btnStyles =
            "bg-surface hover:bg-subtle hover:border-primary/40 border-line text-body";

          if (isSubmitted) {
            if (isCorrectAnswer) {
              btnStyles = "bg-success-tint border-success text-heading font-bold";
            } else if (isUserChoiceWrong) {
              btnStyles = "bg-error-light border-error text-heading font-bold";
            } else {
              btnStyles = "bg-subtle border-line text-muted";
            }
          } else if (isSelected) {
            btnStyles = "bg-primary-light border-primary text-heading font-semibold ring-1 ring-primary";
          }

          return (
            <button
              key={optIdx}
              onClick={() => !isSubmitted && setSelectedOption(opt)}
              disabled={isSubmitted || submitting}
              className={`w-full flex items-center justify-between p-4 rounded-xl text-left text-xs transition border min-h-[44px] ${btnStyles}`}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 h-6 rounded-lg bg-codeblock text-body font-bold flex items-center justify-center text-xs shrink-0 border border-line">
                  {String.fromCharCode(65 + optIdx)}
                </span>
                <span className="leading-relaxed">{opt}</span>
              </div>

              {isSubmitted && isCorrectAnswer && (
                <span className="ml-2 flex shrink-0 items-center gap-1 font-bold text-success"><CheckCircle2 className="w-4 h-4" aria-hidden /> Correct answer</span>
              )}
              {isSubmitted && isUserChoiceWrong && (
                <span className="ml-2 flex shrink-0 items-center gap-1 font-bold text-error"><XCircle className="w-4 h-4" aria-hidden /> Your answer</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Graded Feedback Panel (Appears after submission) */}
      {currentResult && (
        <div
          className={`p-5 rounded-xl border text-xs space-y-3 animate-in fade-in duration-200 ${
            currentResult.correct
              ? "bg-success-tint border-success/30 text-heading"
              : "bg-error-light border-error/30 text-heading"
          }`}
        >
          <div className="flex items-center justify-between font-bold">
            <div className="flex items-center gap-2">
              {currentResult.correct ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-success" />
                  <span className="text-success">Correct!</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-error" />
                  <span className="text-error">Incorrect</span>
                </>
              )}
            </div>

            <span className="text-xs font-semibold text-muted">
              New Topic Mastery: {Math.round(currentResult.new_mastery_score * 100)}%
            </span>
          </div>

          <p className="text-body leading-relaxed font-normal">
            {currentResult.explanation}
          </p>

        </div>
      )}

      {/* Action Footer */}
      <div className="flex items-center justify-end gap-3 pt-2">
        {!currentResult ? (
          <button
            onClick={handleSubmitAnswer}
            disabled={!selectedOption || submitting}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-btn bg-primary hover:bg-primary-hover disabled:opacity-50 text-on-primary text-xs font-bold transition shadow-sm min-h-[44px]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Grading Answer...</span>
              </>
            ) : (
              <span>Submit Answer</span>
            )}
          </button>
        ) : (
          <button
            onClick={handleNextQuestion}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-btn bg-primary hover:bg-primary-hover text-on-primary text-xs font-bold transition shadow-sm min-h-[44px]"
          >
            <span>
              {currentIndex + 1 < questions.length ? "Next Question" : "Complete Quiz"}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
