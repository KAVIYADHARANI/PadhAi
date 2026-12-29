import React, { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { Navbar } from "./components/Navbar";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { CoursePage } from "./pages/CoursePage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { Course } from "./types";
import { api, ApiError } from "./services/api";
import { navigate, Route, useRoute } from "./router";
import { ErrorNote, OfflineBanner } from "./components/ui";
import { Tutor } from "./components/tutor/Tutor";
import { ScreenNotificationBanner } from "./components/buddy/ScreenNotificationBanner";

// Paper 2 study page: only on the development server, never in a production build.
const StudyPage = import.meta.env.DEV ? lazy(() => import("./pages/LookingAwayStudyPage")) : null;

/** Loads the course named in the address, so direct links and refresh work. */
const CourseRoute: React.FC<{ route: Extract<Route, { name: "course" | "lesson" }> }> = ({ route }) => {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const course = courses?.find((c) => c.id === route.courseId);

  const load = useCallback(() => {
    setError(null);
    api.getCourses().then(setCourses, (err) => setError(err instanceof ApiError ? err.message : "The course could not be loaded."));
  }, []);
  useEffect(load, [load]);

  if (course) return <CoursePage key={course.id} course={course} route={route} />;
  return (
    <div className="mx-auto max-w-xl space-y-4 p-6">
      {error ? <ErrorNote message={error} onRetry={load} />
        : courses ? <ErrorNote message="Course not found." />
        : <p role="status" className="text-muted">Loading your course…</p>}
      <button type="button" className="btn-quiet" onClick={() => navigate({ name: "dashboard" })}>Back to dashboard</button>
    </div>
  );
};

const MainContent: React.FC = () => {
  const { user, loading } = useAuth();
  const route = useRoute();

  if (loading) {
    return (
      <div role="status" className="flex min-h-screen flex-col items-center justify-center bg-app">
        <span className="h-32 w-32"><Tutor size="stage" /></span>
        <p className="font-bold text-muted">Signing you in…</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const home = () => navigate({ name: "dashboard" });
  const privacy = () => navigate({ name: "privacy" });

  return (
    <div className="flex min-h-screen flex-col bg-app text-body">
      <ScreenNotificationBanner />
      <OfflineBanner />
      <Navbar onNavigateHome={home} onNavigatePrivacy={privacy} />

      <main className="flex-1">
        {route.name === "privacy" ? (
          <PrivacyPage onBack={home} />
        ) : route.name === "dashboard" ? (
          <DashboardPage
            onSelectCourse={(course, tab = "roadmap") => navigate({ name: "course", courseId: course.id, tab })}
            onNavigatePrivacy={privacy}
          />
        ) : (
          <CourseRoute route={route} />
        )}
      </main>
    </div>
  );
};

export const App: React.FC = () => {
  if (StudyPage && new URLSearchParams(window.location.search).get("study") === "looking-away") {
    return (
      <Suspense fallback={null}>
        <StudyPage />
      </Suspense>
    );
  }

  return (
    <ThemeProvider>
      <AuthProvider>
        <MainContent />
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
