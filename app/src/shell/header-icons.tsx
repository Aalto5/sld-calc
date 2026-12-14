/**
 * The header's inline SVG icons, with legacy's exact markup (index.html §10 and
 * #independentWindowMenu): same attributes, same child elements.
 */

const OUTLINE = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function NavUnitboardIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.65" aria-hidden="true">
      <path d="M12 7.8C9.2 6 6.5 6 3 7v12c3.5-1 6.2-1 9 .8 2.8-1.8 5.5-1.8 9-.8V7c-3.5-1-6.2-1-9 .8Z" />
      <path d="M12 7.8V20" />
    </svg>
  )
}

export function NavChecklistIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.65" aria-hidden="true">
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4.5V3h6v1.5M9 11l2 2 4-4M9 17h6" />
    </svg>
  )
}

export function NavBuilderIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.65" aria-hidden="true">
      <path d="M4 5h16v14H4zM8 9h8M8 13h8" />
    </svg>
  )
}

export function FeedbackIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5" />
    </svg>
  )
}

export function PresetIcon() {
  return (
    <svg className="trait-preset-trigger-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.7">
      <use href="#traitPresetGlyph-gear" />
    </svg>
  )
}

export function WindowMenuIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d="M9 19H4.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2v3M2.5 7.5H21M5.6 5.3h.2M8.1 5.3h.2" />
      <rect x="10" y="10" width="11.5" height="11" rx="2" />
      <path d="M13.5 17.5 18 13m-4.5 0H18v4.5" />
    </svg>
  )
}

export function FontSizeIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d="M2.5 17 7.5 4 12.5 17M4.3 12.4h6.4M14.8 11.1c1.3-1.2 5.8-1.9 5.8 2.1V17m0-3.4h-3.2a2 2 0 0 0 0 4c1.5 0 3.2-1 3.2-2.4M2.5 21h19" />
    </svg>
  )
}

export function FontDecreaseIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d="M2.8 18 8 5l5.2 13M4.7 13h6.6M16 10h6" />
    </svg>
  )
}

export function FontIncreaseIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d="M2.8 18 8 5l5.2 13M4.7 13h6.6M16 10h6M19 7v6" />
    </svg>
  )
}

export function LanguageIcon() {
  return (
    <svg viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.4 2.5 3.7 5.5 3.7 9s-1.3 6.5-3.7 9c-2.4-2.5-3.7-5.5-3.7-9S9.6 5.5 12 3Z" />
    </svg>
  )
}

export function LaunchGlyph() {
  return (
    <svg className="gh-launch-glyph" viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d="M13 4h7v7M20 4l-9 9M9 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </svg>
  )
}

/** The #independentWindowMenu entry glyphs (svg.gh-menu-glyph), by data-window-view. */
export const MENU_GLYPH_PATHS = {
  nexus: 'M3 7 12 2.5 21 7 12 11.5 3 7ZM3 7v10l9 4.5 9-4.5V7M12 11.5v10M7.5 4.8l9 4.5v3.7',
  board: 'M3 3.5h18v17H3zM3 7.5h18M6.5 17v-3M10 17v-6M13.5 17v-4M17 17V9.5M6.5 5.5h.1M9 5.5h.1',
  utility: 'M4 6h7m4 0h5M4 12h3m4 0h9M4 18h11m4 0h1M11 3.5h4v5h-4zM7 9.5h4v5H7zM15 15.5h4v5h-4z',
  both: 'M2 4h20v16H2zM2 7.5h20M12 7.5v12.5M5 16.5v-3M8 16.5v-6M14.5 11h5M14.5 16h5M17.5 9.5v3M16 14.5v3',
  all: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8zM5.5 7h3M7 5.5v3M15.5 8.5l3-3M6 18.5l2-3M16 17h2',
} as const

export function MenuGlyph({ view }: { view: keyof typeof MENU_GLYPH_PATHS }) {
  return (
    <svg className="gh-menu-glyph" viewBox="0 0 24 24" {...OUTLINE} strokeWidth="1.6" aria-hidden="true" focusable="false">
      <path d={MENU_GLYPH_PATHS[view]} />
    </svg>
  )
}
