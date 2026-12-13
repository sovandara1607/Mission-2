"use client";

import React, { useId } from "react";

export type AppleFolderTone = "blue" | "green" | "orange" | "purple" | "red";

const TONE_MAP: Record<
  AppleFolderTone,
  {
    backTop: string;
    backMid: string;
    backBot: string;
    frontTop: string;
    frontBottom: string;
    glyph: string;
  }
> = {
  blue: {
    backTop: "#89D6FF",
    backMid: "#5BB8FB",
    backBot: "#3E9FEF",
    frontTop: "#77CBFE",
    frontBottom: "#3597EE",
    glyph: "#236DAF",
  },
  green: {
    backTop: "#9AF0A5",
    backMid: "#67DC79",
    backBot: "#4AC45E",
    frontTop: "#7FE68F",
    frontBottom: "#3EBA58",
    glyph: "#1E7F34",
  },
  orange: {
    backTop: "#FFD483",
    backMid: "#F7B352",
    backBot: "#EB922E",
    frontTop: "#FAC167",
    frontBottom: "#E7861E",
    glyph: "#964E06",
  },
  purple: {
    backTop: "#E7B9FF",
    backMid: "#CC91F5",
    backBot: "#B472E4",
    frontTop: "#D7A2F7",
    frontBottom: "#A55CDC",
    glyph: "#672C94",
  },
  red: {
    backTop: "#FFA8A5",
    backMid: "#F7827F",
    backBot: "#EC625F",
    frontTop: "#FA908D",
    frontBottom: "#E64F4C",
    glyph: "#9D211E",
  },
};

export function folderToneForDepartment(dept?: string): AppleFolderTone {
  const key = (dept || "").trim().toLowerCase();
  if (key.includes("finance")) return "green";
  if (key.includes("hr") || key.includes("human")) return "purple";
  if (key.includes("ops") || key.includes("operation")) return "orange";
  if (key.includes("sec") || key.includes("admin")) return "red";
  return "blue";
}

interface AppleFolderIconProps {
  colorTone?: AppleFolderTone;
  glyph?: string;
  size?: number;
}

export function AppleFolderIcon({
  colorTone = "blue",
  glyph = "folder",
  size = 96,
}: AppleFolderIconProps) {
  const uid = useId().replace(/:/g, "");
  const palette = TONE_MAP[colorTone];
  const height = Math.round((size * 76) / 96);

  return (
    <div className="ios-folder-svg-wrap" style={{ width: size, height }}>
      <svg
        width={size}
        height={height}
        viewBox="0 0 96 76"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`fb-${uid}`} x1="0" y1="4" x2="0" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.backTop} />
            <stop offset="42%" stopColor={palette.backMid} />
            <stop offset="100%" stopColor={palette.backBot} />
          </linearGradient>
          <linearGradient id={`ff-${uid}`} x1="0" y1="17" x2="0" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={palette.frontTop} />
            <stop offset="100%" stopColor={palette.frontBottom} />
          </linearGradient>
          <filter id={`fs-${uid}`} x="2" y="1" width="92" height="75" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feDropShadow dx="0" dy="2.5" stdDeviation="2.4" floodColor="#000000" floodOpacity="0.12" />
          </filter>
        </defs>

        <ellipse cx="48" cy="71.5" rx="37" ry="3.2" fill="rgba(0, 0, 0, 0.08)" />

        <g filter={`url(#fs-${uid})`}>
          <path
            d="M6 12C6 7.85786 9.35786 4.5 13.5 4.5H32.2C34.95 4.5 37.5 5.95 38.95 8.3L41.4 12.2H82.5C86.6421 12.2 90 15.5579 90 19.7V62.5C90 66.6421 86.6421 70 82.5 70H13.5C9.35786 70 6 66.6421 6 62.5V12Z"
            fill={`url(#fb-${uid})`}
          />
          <rect x="6" y="17.5" width="84" height="52.5" rx="7.5" fill={`url(#ff-${uid})`} />
          <rect x="7" y="18.2" width="82" height="1.1" rx="0.55" fill="rgba(255, 255, 255, 0.5)" />
        </g>
      </svg>

      {glyph && (
        <span
          className="material-symbols-rounded ios-folder-glyph"
          style={{ color: palette.glyph }}
        >
          {glyph}
        </span>
      )}
    </div>
  );
}
