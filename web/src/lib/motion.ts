import React, { useEffect, useRef, useState } from "react";

export const MOTION = {
  duration: {
    instant: 120,
    fast: 160,
    base: 210,
    modal: 250,
    page: 300,
    entrance: 360,
  },
  staggerStepMs: 24,
  maxStaggerIndex: 12,
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

export function usePresence(
  open: boolean,
  exitMs: number = MOTION.duration.modal
): { mounted: boolean; state: "enter" | "exit" } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<"enter" | "exit">(open ? "enter" : "exit");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (open) {
      setMounted(true);
      setState("enter");
      return;
    }

    if (!mounted) return;

    if (prefersReducedMotion() || exitMs <= 0) {
      setMounted(false);
      return;
    }

    setState("exit");
    timerRef.current = setTimeout(() => {
      setMounted(false);
      timerRef.current = null;
    }, exitMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, exitMs, mounted]);

  return { mounted, state };
}

export function staggerStyle(
  index: number,
  stepMs: number = MOTION.staggerStepMs,
  maxIndex: number = MOTION.maxStaggerIndex
): React.CSSProperties {
  return {
    ["--stagger-delay" as string]: `${Math.min(index, maxIndex) * stepMs}ms`,
  };
}
