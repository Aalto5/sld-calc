/**
 * The three parity viewports. isMobile and hasTouch are context options, so a viewport is
 * applied with test.use (per describe block), not by resizing a page:
 *
 *   forEachViewport(test, (viewport) => {
 *     test('codex', async ({ legacyPage, appPage }) => { … })
 *   })
 *
 * Tablet and mobile emulate touch devices: (hover:none) and (pointer:coarse) match, which the
 * legacy CSS uses for the touch-tablet layout and to hide the font-size control (G5). For a
 * mouse-driven narrow window, use withViewport(VIEWPORTS.tablet, { hasTouch: false, isMobile: false }).
 */
export type ViewportName = 'desktop' | 'tablet' | 'mobile'

export interface ViewportPreset {
  readonly name: ViewportName
  readonly width: number
  readonly height: number
  /** Chrome mobile emulation (meta viewport, overlay scrollbars). */
  readonly isMobile: boolean
  /** Touch events and coarse pointer media queries. */
  readonly hasTouch: boolean
}

export const VIEWPORTS: Readonly<Record<ViewportName, ViewportPreset>> = {
  desktop: { name: 'desktop', width: 1440, height: 900, isMobile: false, hasTouch: false },
  tablet: { name: 'tablet', width: 820, height: 1180, isMobile: true, hasTouch: true },
  mobile: { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
}

export const ALL_VIEWPORTS: readonly ViewportPreset[] = [VIEWPORTS.desktop, VIEWPORTS.tablet, VIEWPORTS.mobile]

/** Context options for test.use (device scale factor 1 keeps screenshots small and comparable). */
export interface ViewportUse {
  viewport: { width: number; height: number }
  isMobile: boolean
  hasTouch: boolean
  deviceScaleFactor: number
}

export function viewportUse(preset: ViewportPreset): ViewportUse {
  return { viewport: { width: preset.width, height: preset.height }, isMobile: preset.isMobile, hasTouch: preset.hasTouch, deviceScaleFactor: 1 }
}

/** A preset with some fields changed (e.g. a tablet without touch). */
export function withViewport(preset: ViewportPreset, changes: Partial<Omit<ViewportPreset, 'name'>>): ViewportPreset {
  return { ...preset, ...changes }
}

/** The parts of a Playwright test type this module needs (any test.extend result fits). */
export interface DescribeAndUse {
  describe(title: string, callback: () => void): void
  use(fixtures: ViewportUse): void
}

/** Title suffix of a viewport's describe block: '@mobile 390×844'. */
export function viewportTitle(preset: ViewportPreset): string {
  return `@${preset.name} ${preset.width}×${preset.height}`
}

/**
 * Declares `body` once per viewport, each in a describe block titled '@<name> <w>×<h>' that
 * applies the viewport's context options. Pass the test object the tests are declared with.
 */
export function forEachViewport(testType: DescribeAndUse, body: (viewport: ViewportPreset) => void, presets: readonly ViewportPreset[] = ALL_VIEWPORTS): void {
  for (const preset of presets) {
    testType.describe(viewportTitle(preset), () => {
      testType.use(viewportUse(preset))
      body(preset)
    })
  }
}

/** True when the preset is a phone-sized touch device. */
export function isMobileViewport(preset: ViewportPreset): boolean {
  return preset.isMobile && Math.min(preset.width, preset.height) <= 600
}
