/**
 * Legacy SVG icons. <IconSprite/> renders the symbol definitions once (root layout);
 * <Glyph id="uiStarGlyph"/> renders a reference with the legacy markup:
 *   <svg class="ui-command-glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="#uiStarGlyph"/></svg>
 */
import { TOAST_GLYPHS, UI_SPRITE_SYMBOLS } from './sprites.generated'

export type GlyphId =
  | 'uiCloseGlyph'
  | 'dpsUiResetGlyph'
  | 'uiCheckGlyph'
  | 'uiCopyGlyph'
  | 'uiStarGlyph'
  | 'uiTrashGlyph'
  | 'uiPauseGlyph'
  | 'uiChevronGlyph'

export function IconSprite() {
  return (
    <svg
      className="ui-x-defs"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      // Static, trusted markup generated from the legacy index.html.
      dangerouslySetInnerHTML={{ __html: UI_SPRITE_SYMBOLS }}
    />
  )
}

export interface GlyphProps {
  id: GlyphId
  /** Defaults to the legacy command glyph class. */
  className?: string
}

export function Glyph({ id, className = 'ui-command-glyph' }: GlyphProps) {
  return (
    <svg className={className} aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      <use href={`#${id}`} />
    </svg>
  )
}

/** Toast status icon (the legacy toast cloned traitPresetGlyph-normal/migration/error). */
export function ToastIcon({ type }: { type: keyof typeof TOAST_GLYPHS }) {
  return (
    <svg
      className="toast-icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: TOAST_GLYPHS[type] }}
    />
  )
}
