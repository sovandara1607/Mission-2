"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/motion";

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}

export function ScrollReveal({ children, className = "", delayMs }: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (reduced) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -20px 0px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reduced]);

  return (
    <div
      ref={ref}
      className={`motion-reveal ${visible ? "is-visible" : ""} ${className}`.trim()}
      style={delayMs && !reduced ? { transitionDelay: `${delayMs}ms` } : undefined}
    >
      {children}
    </div>
  );
}

interface CollapsibleProps {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Collapsible({ open, className = "", children }: CollapsibleProps) {
  const innerProps: Record<string, unknown> = {
    className: "motion-collapsible-inner",
  };
  if (!open) {
    innerProps.inert = true;
  }

  return (
    <div
      className={`motion-collapsible ${open ? "is-open" : ""} ${className}`.trim()}
      aria-hidden={!open}
    >
      <div {...innerProps}>{children}</div>
    </div>
  );
}

interface WorkspaceSkeletonProps {
  viewMode: "grid" | "list";
}

export function WorkspaceSkeleton({ viewMode }: WorkspaceSkeletonProps) {
  if (viewMode === "list") {
    return (
      <div className="motion-skeleton-list" role="status" aria-label="Loading files">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="motion-skeleton-row">
            <span className="motion-skeleton-bar sk-icon" />
            <span className="motion-skeleton-bar sk-name" />
            <span className="motion-skeleton-bar sk-meta" />
            <span className="motion-skeleton-bar sk-size" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="motion-skeleton-grid" role="status" aria-label="Loading files">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="motion-skeleton-card">
          <div className="motion-skeleton-bar sk-thumb" />
          <div className="motion-skeleton-bar sk-title" />
          <div className="motion-skeleton-bar sk-sub" />
        </div>
      ))}
    </div>
  );
}
