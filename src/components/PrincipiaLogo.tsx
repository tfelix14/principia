import React from 'react';

/**
 * Principia brand mark — an exercise sheet with checked answers and a pencil.
 * Mirrors the app icon (assets/icon/principia.svg) in a lucide-style stroke glyph
 * so it stays crisp at small sizes. Inherits `currentColor` like lucide icons.
 */
export function PrincipiaLogo({ className, strokeWidth = 2 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* sheet */}
      <path d="M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v5" />
      {/* checked answers */}
      <path d="m7 7.5 1.5 1.5 2.5-2.5" />
      <path d="m7 13 1.5 1.5 2.5-2.5" />
      {/* pencil */}
      <path d="M21.4 13.6a1.9 1.9 0 0 0-2.7-2.7L14 15.6V18.3h2.7z" />
    </svg>
  );
}

export default PrincipiaLogo;
