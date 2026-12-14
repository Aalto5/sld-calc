/**
 * Screenshot parity without extra dependencies: both PNGs are decoded and compared on canvases
 * in a scratch browser page.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { settle } from './ready'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface CompareOptions {
  /** Per-channel tolerance as a fraction of 255 (0 = exact). Default 0.1 (≈ 25 levels). */
  threshold?: number
  /** Largest mismatch ratio that still passes. Default 0. */
  maxDiffRatio?: number
  /** Areas (image pixels, from the top left) that are not compared. */
  ignoreRects?: readonly Rect[]
  /** A size difference fails the comparison unless this is set. Default false. */
  allowSizeMismatch?: boolean
  /** Attachment name prefix. Default 'screenshot'. */
  name?: string
  /** Names of the two inputs. Default ['a', 'b']. */
  labels?: readonly [string, string]
  /** When to attach inputs and diff: on failure (default), always, or never. */
  attach?: 'failure' | 'always' | 'never'
}

export interface CompareResult {
  /** Size of the compared (overlapping) area. */
  width: number
  height: number
  sizeA: { width: number; height: number }
  sizeB: { width: number; height: number }
  sizeMismatch: boolean
  /** Pixels of the overlap outside ignoreRects. */
  comparedPixels: number
  mismatchedPixels: number
  /** mismatchedPixels / comparedPixels (0 when nothing is compared). */
  ratio: number
  /** Overlap of A in faded grey, mismatches in red, ignored areas tinted blue. */
  diffPng: Buffer
  pass: boolean
}

interface CanvasArgs {
  a: string
  b: string
  tolerance: number
  rects: Rect[]
}

interface CanvasResult {
  wa: number
  ha: number
  wb: number
  hb: number
  width: number
  height: number
  compared: number
  mismatched: number
  diff: string
}

/** Runs in the scratch page; must be self-contained. */
async function compareInPage(args: CanvasArgs): Promise<CanvasResult> {
  const load = async (base64: string) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('no 2d context')
    context.drawImage(image, 0, 0)
    return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data }
  }
  const [a, b] = await Promise.all([load(args.a), load(args.b)])
  const width = Math.min(a.width, b.width)
  const height = Math.min(a.height, b.height)
  const out = document.createElement('canvas')
  out.width = Math.max(width, 1)
  out.height = Math.max(height, 1)
  const outContext = out.getContext('2d')
  if (!outContext) throw new Error('no 2d context')
  const diff = outContext.createImageData(out.width, out.height)
  const ignored = (x: number, y: number) => args.rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)
  let compared = 0
  let mismatched = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ia = (y * a.width + x) * 4
      const ib = (y * b.width + x) * 4
      const io = (y * out.width + x) * 4
      const ra = a.data[ia]!
      const ga = a.data[ia + 1]!
      const ba = a.data[ia + 2]!
      const grey = 255 - (255 - (0.299 * ra + 0.587 * ga + 0.114 * ba)) * 0.25
      if (ignored(x, y)) {
        diff.data[io] = grey * 0.6
        diff.data[io + 1] = grey * 0.7
        diff.data[io + 2] = 255
      } else {
        compared++
        let differs = false
        for (let c = 0; c < 4; c++) {
          if (Math.abs(a.data[ia + c]! - b.data[ib + c]!) > args.tolerance) {
            differs = true
            break
          }
        }
        if (differs) {
          mismatched++
          diff.data[io] = 255
          diff.data[io + 1] = 0
          diff.data[io + 2] = 0
        } else {
          diff.data[io] = grey
          diff.data[io + 1] = grey
          diff.data[io + 2] = grey
        }
      }
      diff.data[io + 3] = 255
    }
  }
  outContext.putImageData(diff, 0, 0)
  return { wa: a.width, ha: a.height, wb: b.width, hb: b.height, width, height, compared, mismatched, diff: out.toDataURL('image/png').split(',')[1] ?? '' }
}

function currentTestInfo(): TestInfo | null {
  try {
    return test.info()
  } catch {
    return null
  }
}

/**
 * Compares two PNG screenshots pixel by pixel. A pixel mismatches when any RGBA channel differs
 * by more than threshold × 255. Images of different sizes are compared on their overlap and the
 * size difference is reported (and fails unless allowSizeMismatch). `page` provides the browser:
 * the work happens in a scratch context that is closed afterwards.
 */
export async function compareScreenshots(page: Page, pngA: Buffer, pngB: Buffer, options: CompareOptions = {}): Promise<CompareResult> {
  const threshold = options.threshold ?? 0.1
  const maxDiffRatio = options.maxDiffRatio ?? 0
  const browser = page.context().browser()
  const context = browser ? await browser.newContext() : page.context()
  const scratch = await context.newPage()
  let raw: CanvasResult
  try {
    raw = await scratch.evaluate(compareInPage, {
      a: pngA.toString('base64'),
      b: pngB.toString('base64'),
      tolerance: Math.round(threshold * 255),
      rects: [...(options.ignoreRects ?? [])],
    })
  } finally {
    await scratch.close()
    if (browser) await context.close()
  }
  const sizeMismatch = raw.wa !== raw.wb || raw.ha !== raw.hb
  const ratio = raw.compared ? raw.mismatched / raw.compared : 0
  const result: CompareResult = {
    width: raw.width,
    height: raw.height,
    sizeA: { width: raw.wa, height: raw.ha },
    sizeB: { width: raw.wb, height: raw.hb },
    sizeMismatch,
    comparedPixels: raw.compared,
    mismatchedPixels: raw.mismatched,
    ratio,
    diffPng: Buffer.from(raw.diff, 'base64'),
    pass: ratio <= maxDiffRatio && (!sizeMismatch || !!options.allowSizeMismatch),
  }
  const attach = options.attach ?? 'failure'
  const info = currentTestInfo()
  if (info && (attach === 'always' || (attach === 'failure' && !result.pass))) {
    const name = options.name ?? 'screenshot'
    const [la, lb] = options.labels ?? ['a', 'b']
    await info.attach(`${name} (${la}).png`, { body: pngA, contentType: 'image/png' })
    await info.attach(`${name} (${lb}).png`, { body: pngB, contentType: 'image/png' })
    await info.attach(`${name} (diff).png`, { body: result.diffPng, contentType: 'image/png' })
  }
  return result
}

/** One line describing a comparison result. */
export function describeComparison(result: CompareResult, labels: readonly [string, string] = ['a', 'b']): string {
  const size = result.sizeMismatch
    ? `size differs: ${labels[0]} ${result.sizeA.width}×${result.sizeA.height}, ${labels[1]} ${result.sizeB.width}×${result.sizeB.height} (compared the ${result.width}×${result.height} overlap); `
    : `${result.width}×${result.height}; `
  return `${size}${result.mismatchedPixels} of ${result.comparedPixels} pixels differ (${(result.ratio * 100).toFixed(3)}%)`
}

export interface ShotOptions {
  /** Element to shoot (first match); default: the viewport. */
  selector?: string
  /** Area of the page to shoot, in CSS pixels. */
  clip?: Rect
  fullPage?: boolean
  /** Elements painted over (same colour in both) before shooting. */
  mask?: readonly string[]
  /** Extra CSS injected while shooting (e.g. to hide a blinking element). */
  style?: string
  /** Hide scrollbars while shooting. Default true. */
  hideScrollbars?: boolean
  timeout?: number
}

const SCREENSHOT_STYLE = `
*, *::before, *::after { caret-color: transparent !important; }
`
const NO_SCROLLBARS = `
* { scrollbar-width: none !important; }
*::-webkit-scrollbar { display: none !important; }
`

/**
 * A screenshot with animations finished or cancelled, the caret hidden and the pointer's last
 * hover state kept as is. Waits for fonts and two animation frames first. CSS pixels (scale 'css').
 */
export async function takeShot(target: Page, options: ShotOptions = {}): Promise<Buffer> {
  await settle(target)
  const style = SCREENSHOT_STYLE + ((options.hideScrollbars ?? true) ? NO_SCROLLBARS : '') + (options.style ?? '')
  const common = {
    animations: 'disabled' as const,
    caret: 'hide' as const,
    scale: 'css' as const,
    style,
    timeout: options.timeout,
    mask: (options.mask ?? []).map((selector) => target.locator(selector)),
    maskColor: '#ff00ff',
  }
  if (options.selector) return target.locator(options.selector).first().screenshot(common)
  return target.screenshot({ ...common, clip: options.clip, fullPage: options.fullPage })
}

export interface VisualParityOptions extends ShotOptions, Omit<CompareOptions, 'labels'> {
  /** A different selector for the app side. */
  appSelector?: string
  labels?: readonly [string, string]
  soft?: boolean
}

/**
 * Shoots the same area in both pages (viewport, clip or selector) and asserts the mismatch
 * ratio is at most maxDiffRatio. Inputs and the diff are attached on failure.
 */
export async function expectVisualParity(legacy: Page, app: Page, options: VisualParityOptions = {}): Promise<CompareResult> {
  const labels = options.labels ?? (['legacy', 'app'] as const)
  const shotA = await takeShot(legacy, options)
  const shotB = await takeShot(app, { ...options, selector: options.appSelector ?? options.selector })
  const name = options.name ?? `visual ${options.selector ?? (options.clip ? `clip ${options.clip.x},${options.clip.y} ${options.clip.width}×${options.clip.height}` : 'viewport')}`
  const result = await compareScreenshots(legacy, shotA, shotB, { ...options, name, labels })
  const assertion = options.soft ? expect.soft : expect
  assertion(result.pass, `${name}: ${describeComparison(result, labels)}; allowed ratio ${options.maxDiffRatio ?? 0}`).toBe(true)
  return result
}
