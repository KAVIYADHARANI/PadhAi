import React, { lazy, Suspense, useState } from "react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { Navbar } from "./components/Navbar";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { CoursePage } from "./pages/CoursePage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { Course } from "./types";
import { Loader2 } from "lucide-react";
import { ScreenNotificationBanner } from "./components/buddy/ScreenNotificationBanner";

// Paper 2 study page: only on the development server, never in a production build.
const StudyPage = import.meta.env.DEV ? lazy(() => import("./pages/LookingAwayStudyPage")) : null;

const MainContent: React.FC = () => {
  const { user, loading } = useAuth();
  const isPreview = typeof window !== "undefined" && window.location.search.includes("preview=course");
  const previewCourse: Course = {
    id: 1,
    user_id: 1,
    name: "Data Warehousing & Analytics",
    goal_days: 14,
    hours_per_day: 2,
    level: "intermediate",
    created_at: "2026-11-01T10:00:00Z",
  };

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(isPreview ? previewCourse : null);
  const [view, setView] = useState<"dashboard" | "privacy">("dashboard");

  if (loading && !isPreview) {
    return (
      <div className="min-h-screen bg-app flex flex-col items-center justify-center">
        <Loader2 className="w-10 h-10 text-primary animate-spin mb-4" />
        <p className="text-sm text-muted font-medium">Initializing session...</p>
      </div>
    );
  }

  if (!user && !isPreview) {
    return <LoginPage />;
  }

  return (
    <div className="min-h-screen bg-app flex flex-col text-body transition-colors duration-150">
      <ScreenNotificationBanner />
      <Navbar
        onNavigateHome={() => {
          setSelectedCourse(null);
          setView("dashboard");
        }}
        onNavigatePrivacy={() => {
          setSelectedCourse(null);
          setView("privacy");
        }}
      />

      <main className="flex-1 pb-16">
        {view === "privacy" ? (
          <PrivacyPage onBack={() => setView("dashboard")} />
        ) : selectedCourse ? (
          <CoursePage
            course={selectedCourse}
            onBack={() => setSelectedCourse(null)}
          />
        ) : (
          <DashboardPage
            onSelectCourse={(course) => setSelectedCourse(course)}
            onNavigatePrivacy={() => setView("privacy")}
          />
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
