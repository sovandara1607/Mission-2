"use client";

import React from "react";

export type AppleIconName =
  | "ellipsis"
  | "sidebar"
  | "chevron-left"
  | "chevron-right"
  | "chevron-down"
  | "cloud"
  | "archive"
  | "trash"
  | "server"
  | "clock"
  | "people"
  | "folder"
  | "folder-plus"
  | "upload"
  | "doc-plus"
  | "list"
  | "grid"
  | "info"
  | "sync"
  | "search"
  | "close"
  | "moon"
  | "sun"
  | "signout"
  | "hard-drive"
  | "download"
  | "eye"
  | "pencil"
  | "restore"
  | "check"
  | "check-circle"
  | "alert-circle"
  | "sort"
  | "arrow-up"
  | "arrow-down"
  | "refresh"
  | "copy"
  | "key"
  | "user-plus"
  | "building"
  | "play"
  | "pause"
  | "chevron-up";

interface AppleIconProps {
  name: AppleIconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
}

export function AppleIcon({
  name,
  size = 18,
  className = "",
  strokeWidth = 1.5,
}: AppleIconProps) {
  const classes = className ? `apple-icon ${className}` : "apple-icon";

  switch (name) {
    case "ellipsis":
      return (
        <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" className={classes} aria-hidden="true">
          <circle cx="4.5" cy="10" r="1.45" />
          <circle cx="10" cy="10" r="1.45" />
          <circle cx="15.5" cy="10" r="1.45" />
        </svg>
      );

    case "sidebar":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="2.2" y="3.5" width="15.6" height="13" rx="2.6" />
          <line x1="7.2" y1="3.8" x2="7.2" y2="16.2" />
          <line x1="4.2" y1="6.8" x2="5.4" y2="6.8" />
          <line x1="4.2" y1="9.4" x2="5.4" y2="9.4" />
        </svg>
      );

    case "chevron-left":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M12.5 4.8L7.3 10L12.5 15.2" />
        </svg>
      );

    case "chevron-right":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M7.5 4.8L12.7 10L7.5 15.2" />
        </svg>
      );

    case "chevron-down":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M5.2 7.6L10 12.4L14.8 7.6" />
        </svg>
      );

    case "cloud":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M5.8 15.2H14.5C16.25 15.2 17.6 13.85 17.6 12.1C17.6 10.52 16.45 9.22 14.92 9.02C14.48 6.45 12.25 4.6 9.6 4.6C6.7 4.6 4.4 6.85 4.3 9.72C3.08 10.12 2.2 11.24 2.2 12.55C2.2 14.02 3.4 15.2 5.8 15.2Z" />
        </svg>
      );

    case "archive":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="2.6" y="3.5" width="14.8" height="3.4" rx="1.1" />
          <path d="M4 6.9V14.8C4 15.8 4.8 16.5 5.8 16.5H14.2C15.2 16.5 16 15.8 16 14.8V6.9" />
          <path d="M8.2 10.2H11.8" />
        </svg>
      );

    case "trash":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M3.6 5.5H16.4" />
          <path d="M7.6 5.5V4.1C7.6 3.5 8.1 3 8.7 3H11.3C11.9 3 12.4 3.5 12.4 4.1V5.5" />
          <path d="M5.2 5.5L5.9 15.2C5.98 16.22 6.82 17 7.84 17H12.16C13.18 17 14.02 16.22 14.1 15.2L14.8 5.5" />
          <path d="M8.4 8.6V13.8" />
          <path d="M11.6 8.6V13.8" />
        </svg>
      );

    case "server":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="2.8" y="3.5" width="14.4" height="5.2" rx="1.6" />
          <rect x="2.8" y="11.3" width="14.4" height="5.2" rx="1.6" />
          <circle cx="5.6" cy="6.1" r="0.7" fill="currentColor" stroke="none" />
          <circle cx="5.6" cy="13.9" r="0.7" fill="currentColor" stroke="none" />
        </svg>
      );

    case "clock":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 6V10.2L12.8 11.9" />
        </svg>
      );

    case "people":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="7.8" cy="7.1" r="2.6" />
          <path d="M2.8 15.6C3.2 13.1 5.2 11.7 7.8 11.7C10.4 11.7 12.4 13.1 12.8 15.6" />
          <circle cx="13.6" cy="7.8" r="2.0" />
          <path d="M13.6 11.8C15.4 11.9 16.9 13.1 17.3 15.1" />
        </svg>
      );

    case "folder":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M2.6 5.6C2.6 4.6 3.4 3.8 4.4 3.8H7.8L9.5 5.6H15.6C16.6 5.6 17.4 6.4 17.4 7.4V14.4C17.4 15.4 16.6 16.2 15.6 16.2H4.4C3.4 16.2 2.6 15.4 2.6 14.4V5.6Z" />
        </svg>
      );

    case "folder-plus":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M2.6 5.6C2.6 4.6 3.4 3.8 4.4 3.8H7.8L9.5 5.6H15.6C16.6 5.6 17.4 6.4 17.4 7.4V14.4C17.4 15.4 16.6 16.2 15.6 16.2H4.4C3.4 16.2 2.6 15.4 2.6 14.4V5.6Z" />
          <path d="M10 8.8V13" />
          <path d="M7.9 10.9H12.1" />
        </svg>
      );

    case "upload":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M10 12.6V3.6" />
          <path d="M6.6 6.8L10 3.4L13.4 6.8" />
          <path d="M3.6 12.5V14.8C3.6 15.8 4.4 16.6 5.4 16.6H14.6C15.6 16.6 16.4 15.8 16.4 14.8V12.5" />
        </svg>
      );

    case "doc-plus":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M5.4 2.8H11.6L15.2 6.4V15.4C15.2 16.4 14.4 17.2 13.4 17.2H5.4C4.4 17.2 3.6 16.4 3.6 15.4V4.6C3.6 3.6 4.4 2.8 5.4 2.8Z" />
          <path d="M11.4 2.8V6.6H15.2" />
          <path d="M9.4 9.5V13.7" />
          <path d="M7.3 11.6H11.5" />
        </svg>
      );

    case "list":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="4.3" cy="5.8" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="4.3" cy="10" r="0.8" fill="currentColor" stroke="none" />
          <circle cx="4.3" cy="14.2" r="0.8" fill="currentColor" stroke="none" />
          <line x1="7.2" y1="5.8" x2="16.4" y2="5.8" />
          <line x1="7.2" y1="10" x2="16.4" y2="10" />
          <line x1="7.2" y1="14.2" x2="16.4" y2="14.2" />
        </svg>
      );

    case "grid":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="3.2" y="3.2" width="5.4" height="5.4" rx="1.4" />
          <rect x="11.4" y="3.2" width="5.4" height="5.4" rx="1.4" />
          <rect x="3.2" y="11.4" width="5.4" height="5.4" rx="1.4" />
          <rect x="11.4" y="11.4" width="5.4" height="5.4" rx="1.4" />
        </svg>
      );

    case "info":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 9.4V13.8" />
          <circle cx="10" cy="6.6" r="0.85" fill="currentColor" stroke="none" />
        </svg>
      );

    case "sync":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M15.8 7.8C14.9 5.3 12.6 3.6 9.9 3.6C6.9 3.6 4.4 5.7 3.8 8.5" />
          <path d="M16.4 4.4V8H12.8" />
          <path d="M4.2 12.2C5.1 14.7 7.4 16.4 10.1 16.4C13.1 16.4 15.6 14.3 16.2 11.5" />
          <path d="M3.6 15.6V12H7.2" />
        </svg>
      );

    case "search":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="9.1" cy="9.1" r="5.5" />
          <path d="M13.2 13.2L16.6 16.6" />
        </svg>
      );

    case "close":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M5.5 5.5L14.5 14.5" />
          <path d="M14.5 5.5L5.5 14.5" />
        </svg>
      );

    case "moon":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M15.6 12.6C14.7 13 13.7 13.2 12.6 13.2C8.9 13.2 6 10.3 6 6.6C6 5.5 6.2 4.5 6.7 3.6C4.4 4.5 2.8 6.8 2.8 9.5C2.8 13.2 5.8 16.2 9.5 16.2C12.2 16.2 14.5 14.6 15.6 12.6Z" />
        </svg>
      );

    case "sun":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="3.4" />
          <path d="M10 2.6V4.1" />
          <path d="M10 15.9V17.4" />
          <path d="M2.6 10H4.1" />
          <path d="M15.9 10H17.4" />
          <path d="M4.8 4.8L5.9 5.9" />
          <path d="M14.1 14.1L15.2 15.2" />
          <path d="M15.2 4.8L14.1 5.9" />
          <path d="M5.9 14.1L4.8 15.2" />
        </svg>
      );

    case "signout":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M8.5 3.6H5.2C4.2 3.6 3.4 4.4 3.4 5.4V14.6C3.4 15.6 4.2 16.4 5.2 16.4H8.5" />
          <path d="M12.8 6.8L16.2 10L12.8 13.2" />
          <path d="M8.2 10H16" />
        </svg>
      );

    case "hard-drive":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M3.2 11.4L4.8 4.8C5 4 5.7 3.5 6.5 3.5H13.5C14.3 3.5 15 4 15.2 4.8L16.8 11.4" />
          <rect x="2.8" y="11.4" width="14.4" height="5.1" rx="1.6" />
          <circle cx="14.2" cy="14" r="0.8" fill="currentColor" stroke="none" />
          <line x1="5.4" y1="14" x2="9.6" y2="14" />
        </svg>
      );

    case "download":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M10 3.6V12.6" />
          <path d="M6.6 9.4L10 12.8L13.4 9.4" />
          <path d="M3.6 12.5V14.8C3.6 15.8 4.4 16.6 5.4 16.6H14.6C15.6 16.6 16.4 15.8 16.4 14.8V12.5" />
        </svg>
      );

    case "eye":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M2.2 10C3.8 6.8 6.7 5 10 5C13.3 5 16.2 6.8 17.8 10C16.2 13.2 13.3 15 10 15C6.7 15 3.8 13.2 2.2 10Z" />
          <circle cx="10" cy="10" r="2.3" />
        </svg>
      );

    case "pencil":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M13.6 3.6L16.4 6.4L7.1 15.7L3.6 16.4L4.3 12.9L13.6 3.6Z" />
          <path d="M11.8 5.4L14.6 8.2" />
        </svg>
      );

    case "restore":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M4 8.5C4.9 5.5 7.5 3.6 10.4 3.6C13.9 3.6 16.6 6.4 16.6 10C16.6 13.6 13.8 16.4 10.2 16.4C7.6 16.4 5.3 14.9 4.3 12.6" />
          <path d="M3.5 4.8V8.8H7.5" />
          <path d="M10.2 7V10.2L12.4 11.5" />
        </svg>
      );

    case "check":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M4.6 10.4L8.2 14L15.4 6.2" />
        </svg>
      );

    case "check-circle":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7.2" />
          <path d="M6.8 10.3L9.1 12.6L13.4 7.8" />
        </svg>
      );

    case "alert-circle":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 6.4V10.5" />
          <circle cx="10" cy="13.4" r="0.85" fill="currentColor" stroke="none" />
        </svg>
      );

    case "sort":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M4 6H16" />
          <path d="M6.4 10H13.6" />
          <path d="M8.8 14H11.2" />
        </svg>
      );

    case "arrow-up":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M10 15.6V4.4" />
          <path d="M5.6 8.8L10 4.4L14.4 8.8" />
        </svg>
      );

    case "arrow-down":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M10 4.4V15.6" />
          <path d="M5.6 11.2L10 15.6L14.4 11.2" />
        </svg>
      );

    case "refresh":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M15.8 7.8C14.9 5.3 12.6 3.6 9.9 3.6C6.4 3.6 3.6 6.4 3.6 10C3.6 13.6 6.4 16.4 10 16.4C12.8 16.4 15.1 14.7 16 12.2" />
          <path d="M16.4 4.4V8H12.8" />
        </svg>
      );

    case "copy":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
          <path d="M4.6 13H4.4C3.4 13 2.6 12.2 2.6 11.2V4.4C2.6 3.4 3.4 2.6 4.4 2.6H11.2C12.2 2.6 13 3.4 13 4.4V4.6" />
        </svg>
      );

    case "key":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="7.2" cy="10" r="3.4" />
          <path d="M10.6 10H17.2" />
          <path d="M14.6 10V12.6" />
          <path d="M17.2 10V12.2" />
        </svg>
      );

    case "user-plus":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <circle cx="8" cy="7" r="2.8" />
          <path d="M3 16C3.4 13.2 5.4 11.7 8 11.7C10.6 11.7 12.6 13.2 13 16" />
          <path d="M15.4 7.6V12" />
          <path d="M13.2 9.8H17.6" />
        </svg>
      );

    case "building":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="4" y="3.2" width="12" height="13.6" rx="1.6" />
          <path d="M7.5 6.8H8.5M11.5 6.8H12.5M7.5 10H8.5M11.5 10H12.5M8.5 16.8V13.4H11.5V16.8" />
        </svg>
      );

    case "play":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M6.4 4.8L15.4 10L6.4 15.2V4.8Z" />
        </svg>
      );

    case "pause":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <rect x="5.4" y="4.5" width="3.2" height="11" rx="0.9" />
          <rect x="11.4" y="4.5" width="3.2" height="11" rx="0.9" />
        </svg>
      );

    case "chevron-up":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={classes}
          aria-hidden="true"
        >
          <path d="M5.2 12.4L10 7.6L14.8 12.4" />
        </svg>
      );
  }
}
