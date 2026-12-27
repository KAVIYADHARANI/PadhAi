import React, { useState } from "react";
import { BookOpen, ChevronDown, LogOut, Shield, UserCircle } from "lucide-react";
import { PRODUCT_NAME, TAGLINE } from "../brand";
import { useAuth } from "../contexts/AuthContext";
import { ThemeToggle } from "./ThemeToggle";

interface NavbarProps {
  onNavigateHome?: () => void;
  onNavigatePrivacy?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onNavigateHome, onNavigatePrivacy }) => {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const displayUser = user?.email || user?.displayName || "Learner";

  return (
    <header className="sticky top-0 z-50 w-full bg-surface border-b border-line shadow-sm transition-colors duration-150">
      <div className="px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Brand identity */}
        <button
          onClick={onNavigateHome}
          className="flex items-center gap-3 group text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl p-1"
          aria-label={`${PRODUCT_NAME} Home`}
        >
          <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center shadow-md shadow-primary/15 transition-transform shrink-0">
            <BookOpen className="w-5 h-5 text-on-primary" />
          </div>
          <div className="hidden sm:block">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-xl tracking-tight text-heading">
                {PRODUCT_NAME}
              </span>
            </div>
            <p className="text-xs text-muted font-medium">{TAGLINE}</p>
          </div>
        </button>

        {/* Utility & User actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle showLabel />

          {user ? (
            <div
              className="relative"
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}
              onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
            >
              <button type="button" className="btn border border-line bg-subtle px-3 text-sm text-body" onClick={() => setOpen(!open)}
                aria-label="Account menu" aria-expanded={open} title={displayUser}>
                <UserCircle size={20} aria-hidden className="text-primary" />
                <span className="max-w-[220px] truncate max-md:sr-only">{displayUser}</span>
                <ChevronDown size={16} aria-hidden />
              </button>
              {open && (
                <div className="absolute right-0 top-full mt-1 w-60 rounded-lg border border-line bg-surface p-1 shadow-3">
                  {onNavigatePrivacy && (
                    <button type="button" className="btn w-full justify-start text-sm hover:bg-subtle" onClick={() => { setOpen(false); onNavigatePrivacy(); }}>
                      <Shield size={16} aria-hidden /> Privacy & delete account
                    </button>
                  )}
                  <button type="button" className="btn w-full justify-start text-sm text-error hover:bg-error-tint" onClick={() => logout()}>
                    <LogOut size={16} aria-hidden /> Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
};
