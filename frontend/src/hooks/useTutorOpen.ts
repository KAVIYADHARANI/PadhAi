import { useEffect, useState } from "react";

/** From this width there is free space beside the page for the open tutor (Tailwind's xl). */
const WIDE = 1280;
const isWide = () => window.innerWidth >= WIDE;
const keyFor = (wide: boolean) => `tutor_open_${wide ? "wide" : "small"}`;

function read(wide: boolean): boolean {
  try {
    const saved = localStorage.getItem(keyFor(wide));
    return saved === null ? wide : saved === "true";
  } catch {
    return wide;
  }
}

/**
 * Whether the corner tutor is open. With no choice made yet she is open on wide screens and a small
 * button elsewhere. The choice is remembered, separately for wide and small screens.
 */
export function useTutorOpen(): [boolean, (open: boolean) => void] {
  const [wide, setWide] = useState(isWide);
  const [open, setOpen] = useState(() => read(isWide()));
  useEffect(() => {
    const onResize = () => setWide(isWide());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => setOpen(read(wide)), [wide]);
  const choose = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(keyFor(wide), String(next));
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  };
  return [open, choose];
}
