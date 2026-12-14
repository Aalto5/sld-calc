/**
 * DOM parity: a normalized, JSON-serializable snapshot of a region, a structural diff with
 * readable paths, and an assertion that compares the same region in both apps.
 *
 * A node keeps what the legacy CSS and scripts depend on: tag, id, classes (sorted), selected
 * attributes, direct text (whitespace collapsed), computed visibility, inertness, and optional
 * computed styles and live properties. Comments, whitespace-only text, <script>, <style>,
 * <template> and <noscript> are dropped, so markup that differs only in formatting, class
 * order or comments snapshots the same.
 */
import { expect, test, type Frame, type Locator, type Page } from '@playwright/test'
import { APP_BASE, LEGACY_BASE } from './ready'

export interface DomNode {
  tag: string
  id?: string
  /** Sorted, ignored classes removed. */
  classes?: string[]
  /** Selected attributes, sorted by name. URLs are normalized (see normalizeUrl). */
  attrs?: Record<string, string>
  /** Direct text nodes joined with a space, whitespace collapsed and trimmed. */
  text?: string
  /** Element.checkVisibility with visibility:hidden checked (display:none on itself or an ancestor, visibility, content-visibility). */
  visible: boolean
  /** Inside an [inert] subtree. */
  inert?: true
  /** Computed styles listed in options.includeStyles. */
  styles?: Record<string, string>
  /** Live properties listed in options.includeProperties (value, checked, …). */
  props?: Record<string, string | number | boolean | null>
  /** Element children left out by maxDepth or an opaque selector. */
  truncated?: number
  children: DomNode[]
}

export type Pattern = string | RegExp

export interface TextContext {
  path: string
  node: DomNode
}

export interface SnapshotOptions {
  /** Elements matching any of these are left out with their subtree. */
  ignoreSelectors?: readonly string[]
  /** Elements matching any of these are replaced by their children (wrapper elements). */
  unwrapSelectors?: readonly string[]
  /** Elements matching any of these are recorded without their children (e.g. 'svg'). */
  opaqueSelectors?: readonly string[]
  /** Attributes to drop: exact names or patterns. */
  ignoreAttributes?: readonly Pattern[]
  /** Extra attributes to record besides the defaults: exact names or patterns. */
  includeAttributes?: readonly Pattern[]
  /** Classes to drop: exact names or patterns. */
  ignoreClasses?: readonly Pattern[]
  /** Depth below the root to record; deeper element children are only counted. Default unlimited. */
  maxDepth?: number
  /** Computed style properties to record, e.g. ['display', 'font-size']. */
  includeStyles?: readonly string[]
  /** Live DOM properties to record, e.g. ['value', 'checked']. */
  includeProperties?: readonly string[]
  /** Leave invisible subtrees out entirely. Default false. */
  pruneHidden?: boolean
  /** Rewrites a node's text (after whitespace collapsing); return '' to drop it. */
  text?: (text: string, context: TextContext) => string
  /** Rewrites a URL attribute after the default normalization. */
  url?: (value: string, attribute: string) => string
  /** Wait this long for the selector to be attached. Default 10 s. */
  timeout?: number
  /** Wait for fonts and two animation frames first. Default true. */
  settle?: boolean
}

/** Attributes recorded by default, besides data-* and aria-*. */
export const DEFAULT_ATTRIBUTES = ['role', 'type', 'disabled', 'hidden', 'title', 'href', 'src', 'xlink:href'] as const

const URL_ATTRIBUTES = new Set(['href', 'src', 'xlink:href', 'action', 'poster', 'data'])
const BOOLEAN_ATTRIBUTES = new Set(['disabled', 'hidden', 'inert', 'open', 'checked', 'selected', 'required', 'readonly', 'multiple', 'autofocus', 'novalidate', 'defer', 'async'])

/* ── Collection (runs in the page; must be self-contained) ── */

interface SerializedPattern {
  source: string
  flags: string
  exact: string | null
}

interface CollectArgs {
  ignore: string
  unwrap: string
  opaque: string
  include: SerializedPattern[]
  styles: string[]
  props: string[]
  maxDepth: number
  pruneHidden: boolean
  defaults: string[]
  urlAttributes: string[]
}

interface RawNode {
  tag: string
  id: string
  classes: string[]
  attrs: [string, string][]
  text: string
  visible: boolean
  inert: boolean
  styles: [string, string][]
  props: [string, string | number | boolean | null][]
  truncated: number
  children: RawNode[]
}

function collect(root: Element, args: CollectArgs): RawNode | null {
  const skipTags = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'])
  const include = args.include.map((p) => (p.exact !== null ? p.exact : new RegExp(p.source, p.flags.replace('g', ''))))
  const defaults = new Set(args.defaults)
  const urlAttributes = new Set(args.urlAttributes)
  const wanted = (name: string) =>
    name.startsWith('data-') || name.startsWith('aria-') || defaults.has(name) || include.some((p) => (typeof p === 'string' ? p === name : p.test(name)))
  const is = (el: Element, selector: string) => selector !== '' && el.matches(selector)
  const collapse = (value: string) => value.replace(/\s+/g, ' ').trim()

  const isVisible = (el: Element, parentVisible: boolean): boolean => {
    if (el.checkVisibility({ checkVisibilityCSS: true })) return true
    // display:contents has no box of its own; it shows when its parent does.
    if (parentVisible && getComputedStyle(el).display === 'contents') return getComputedStyle(el).visibility === 'visible'
    return false
  }

  // Element children and direct text, with unwrapped wrappers flattened into their parent.
  const contents = (el: Element, texts: string[], kids: Element[]) => {
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = collapse(child.nodeValue ?? '')
        if (text) texts.push(text)
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const element = child as Element
        if (skipTags.has(element.tagName.toUpperCase()) || is(element, args.ignore)) continue
        if (is(element, args.unwrap)) contents(element, texts, kids)
        else kids.push(element)
      }
    }
  }

  const visit = (el: Element, depth: number, parentVisible: boolean): RawNode | null => {
    const visible = isVisible(el, parentVisible)
    if (args.pruneHidden && !visible) return null
    const attrs: [string, string][] = []
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name === 'id' || name === 'class' || !wanted(name)) continue
      let value = attr.value
      if (urlAttributes.has(name) && value && !value.startsWith('#')) {
        try {
          value = new URL(value, document.baseURI).href
        } catch {
          /* keep the raw value */
        }
      }
      attrs.push([name, value])
    }
    const computed = args.styles.length ? getComputedStyle(el) : null
    const styles: [string, string][] = computed ? args.styles.map((name) => [name, computed.getPropertyValue(name)]) : []
    const props: [string, string | number | boolean | null][] = []
    for (const name of args.props) {
      if (!(name in el)) continue
      const value = (el as unknown as Record<string, unknown>)[name]
      if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') props.push([name, value])
    }
    const texts: string[] = []
    const kids: Element[] = []
    contents(el, texts, kids)
    const node: RawNode = {
      tag: el.tagName.toLowerCase(),
      id: el.id,
      classes: Array.from(el.classList),
      attrs,
      text: texts.join(' '),
      visible,
      inert: !!el.closest('[inert]'),
      styles,
      props,
      truncated: 0,
      children: [],
    }
    if (depth >= args.maxDepth || is(el, args.opaque)) {
      node.truncated = kids.length
      return node
    }
    for (const kid of kids) {
      const child = visit(kid, depth + 1, visible)
      if (child) node.children.push(child)
    }
    return node
  }

  const parent = root.parentElement
  const parentVisible = parent ? parent.checkVisibility({ checkVisibilityCSS: true }) : true
  return visit(root, 0, parentVisible)
}

/* ── Normalization (Node side) ── */

function serializePatterns(patterns: readonly Pattern[] | undefined): SerializedPattern[] {
  return (patterns ?? []).map((p) => (typeof p === 'string' ? { source: '', flags: '', exact: p } : { source: p.source, flags: p.flags, exact: null }))
}

function matchesAny(value: string, patterns: readonly Pattern[] | undefined): boolean {
  return !!patterns?.some((p) => {
    if (typeof p === 'string') return p === value
    p.lastIndex = 0
    return p.test(value)
  })
}

/**
 * Same-origin URLs become paths relative to the app or legacy base ('asset/brand/logo.png'),
 * without the legacy cache-busting `v` parameter; fragments and other origins are kept.
 */
export function normalizeUrl(value: string, origin: string): string {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return value
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return value
  }
  if (url.protocol === 'data:') return value.length > 64 ? `${value.slice(0, 48)}…(${value.length} chars)` : value
  if (url.origin !== origin) return url.href
  url.searchParams.delete('v')
  let pathname = url.pathname
  for (const base of [APP_BASE, LEGACY_BASE].sort((a, b) => b.length - a.length)) {
    if (pathname.startsWith(base)) {
      pathname = pathname.slice(base.length)
      break
    }
  }
  return `${pathname}${url.search}${url.hash}`
}

/**
 * Removes Vite's content hash from built asset paths ('assets/logo-Ab3dE_9z.png' →
 * 'assets/logo.png'), for SnapshotOptions.url when the production build is compared.
 */
export function stripAssetHash(value: string): string {
  return value.replace(/(^|\/)([^/?#]+)-[A-Za-z0-9_-]{8}(\.[a-z0-9]+)(?=$|[?#])/i, '$1$2$3')
}

function label(node: DomNode): string {
  if (node.id) return `${node.tag}#${node.id}`
  const classes = node.classes ?? []
  if (!classes.length) return node.tag
  return `${node.tag}.${classes.slice(0, 2).join('.')}${classes.length > 2 ? '…' : ''}`
}

/** Path labels of `nodes`, with [n] (0-based, among same-label siblings) where a label repeats. */
function childLabels(nodes: readonly DomNode[]): string[] {
  const labels = nodes.map(label)
  const totals = new Map<string, number>()
  for (const l of labels) totals.set(l, (totals.get(l) ?? 0) + 1)
  const seen = new Map<string, number>()
  return labels.map((l) => {
    if ((totals.get(l) ?? 0) < 2) return l
    const n = seen.get(l) ?? 0
    seen.set(l, n + 1)
    return `${l}[${n}]`
  })
}

/** A DomNode with empty fields left out and a fixed key order, so JSON.stringify can serve as a structural hash. */
function makeNode(n: DomNode): DomNode {
  return {
    tag: n.tag,
    ...(n.id ? { id: n.id } : {}),
    ...(n.classes?.length ? { classes: n.classes } : {}),
    ...(n.attrs && Object.keys(n.attrs).length ? { attrs: n.attrs } : {}),
    ...(n.text ? { text: n.text } : {}),
    visible: n.visible,
    ...(n.inert ? { inert: true as const } : {}),
    ...(n.styles && Object.keys(n.styles).length ? { styles: n.styles } : {}),
    ...(n.props && Object.keys(n.props).length ? { props: n.props } : {}),
    ...(n.truncated ? { truncated: n.truncated } : {}),
    children: n.children,
  }
}

function normalize(raw: RawNode, options: SnapshotOptions, origin: string): DomNode {
  const attrs: [string, string][] = []
  for (const [name, rawValue] of raw.attrs) {
    if (matchesAny(name, options.ignoreAttributes)) continue
    let value = rawValue
    if (BOOLEAN_ATTRIBUTES.has(name) && (value === '' || value.toLowerCase() === name)) value = ''
    if (URL_ATTRIBUTES.has(name)) {
      value = normalizeUrl(value, origin)
      if (options.url) value = options.url(value, name)
    }
    attrs.push([name, value])
  }
  attrs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return makeNode({
    tag: raw.tag,
    id: raw.id,
    classes: [...new Set(raw.classes)].filter((c) => !matchesAny(c, options.ignoreClasses)).sort(),
    attrs: Object.fromEntries(attrs),
    text: raw.text,
    visible: raw.visible,
    ...(raw.inert ? { inert: true as const } : {}),
    styles: Object.fromEntries(raw.styles),
    props: Object.fromEntries(raw.props),
    truncated: raw.truncated,
    children: raw.children.map((child) => normalize(child, options, origin)),
  })
}

/** Applies options.text, giving each call the node's path. */
function transformText(node: DomNode, transform: NonNullable<SnapshotOptions['text']>, path: string): DomNode {
  const labels = childLabels(node.children)
  const children = node.children.map((child, i) => transformText(child, transform, `${path} > ${labels[i]}`))
  return makeNode({ ...node, text: transform(node.text ?? '', { path, node }), children })
}

/* ── Public API ── */

function locatorFor(target: Page | Frame, selector: string | Locator): Locator {
  return typeof selector === 'string' ? target.locator(selector).first() : selector.first()
}

/**
 * A normalized snapshot of the first element matching `selector` (CSS or Playwright selector)
 * and its subtree.
 */
export async function snapshotRegion(target: Page | Frame, selector: string | Locator, options: SnapshotOptions = {}): Promise<DomNode> {
  const locator = locatorFor(target, selector)
  const timeout = options.timeout ?? 10_000
  try {
    await locator.waitFor({ state: 'attached', timeout })
  } catch {
    throw new Error(`snapshotRegion: ${String(selector)} is not in ${target.url()} after ${timeout} ms`)
  }
  if (options.settle ?? true) {
    await locator.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    })
  }
  const args: CollectArgs = {
    ignore: (options.ignoreSelectors ?? []).join(', '),
    unwrap: (options.unwrapSelectors ?? []).join(', '),
    opaque: (options.opaqueSelectors ?? []).join(', '),
    include: serializePatterns(options.includeAttributes),
    styles: [...(options.includeStyles ?? [])],
    props: [...(options.includeProperties ?? [])],
    maxDepth: options.maxDepth ?? Number.MAX_SAFE_INTEGER,
    pruneHidden: options.pruneHidden ?? false,
    defaults: [...DEFAULT_ATTRIBUTES],
    urlAttributes: [...URL_ATTRIBUTES],
  }
  const raw = await locator.evaluate(collect, args)
  if (!raw) throw new Error(`snapshotRegion: ${String(selector)} is hidden and pruneHidden is set`)
  const snapshot = normalize(raw, options, new URL(target.url()).origin)
  return options.text ? transformText(snapshot, options.text, label(snapshot)) : snapshot
}

/* ── Diff ── */

export type DifferenceKind = 'missing' | 'extra' | 'tag' | 'id' | 'class' | 'attribute' | 'text' | 'visible' | 'inert' | 'style' | 'property' | 'truncated'

export interface DomDifference {
  /** 'main#mainLayout > section#panelLeft > div.card[2]' */
  path: string
  kind: DifferenceKind
  /** Attribute, style or property name. */
  name?: string
  a?: unknown
  b?: unknown
  /** One line: '<path> <what>: <a> → <b>'. */
  message: string
}

export interface DiffOptions {
  /** Names of the two sides in messages. Default ['a', 'b']. */
  labels?: readonly [string, string]
  /** Stop after this many differences. Default 500. */
  limit?: number
}

const hashes = new WeakMap<DomNode, string>()
function hash(node: DomNode): string {
  let h = hashes.get(node)
  if (h === undefined) {
    h = JSON.stringify(node)
    hashes.set(node, h)
  }
  return h
}

function quote(value: unknown): string {
  if (value === undefined) return '(absent)'
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  const short = text.length > 80 ? `${text.slice(0, 77)}…` : text
  return typeof value === 'string' ? JSON.stringify(short) : short
}

function describe(node: DomNode): string {
  const parts = [label(node)]
  if (node.text) parts.push(quote(node.text))
  if (!node.visible) parts.push('(hidden)')
  const descendants = (n: DomNode): number => n.children.reduce((sum, c) => sum + 1 + descendants(c), 0)
  const count = descendants(node)
  if (count) parts.push(`+${count} descendants`)
  return parts.join(' ')
}

/** How unlike two sibling candidates are: 0 equal, < 2 worth pairing, Infinity never. */
function distance(a: DomNode, b: DomNode): number {
  if (hash(a) === hash(b)) return 0
  if (a.tag !== b.tag) return Infinity
  if ((a.id || b.id) && a.id !== b.id) return Infinity
  const ca = new Set(a.classes ?? [])
  const cb = new Set(b.classes ?? [])
  const union = new Set([...ca, ...cb]).size
  const shared = [...ca].filter((c) => cb.has(c)).length
  let cost = 0.2
  if (union) cost += 0.6 * (1 - shared / union)
  if ((a.text ?? '') !== (b.text ?? '')) cost += 0.3
  const keys = new Set([...Object.keys(a.attrs ?? {}), ...Object.keys(b.attrs ?? {})])
  if (keys.size) cost += (0.4 * [...keys].filter((k) => a.attrs?.[k] !== b.attrs?.[k]).length) / keys.size
  const na = a.children.length
  const nb = b.children.length
  if (na !== nb) cost += (0.3 * Math.abs(na - nb)) / Math.max(na, nb)
  return Math.min(cost, 1.9)
}

type Step = { kind: 'pair'; i: number; j: number } | { kind: 'missing'; i: number } | { kind: 'extra'; j: number }

/** Aligns two child lists (edit distance: insert/delete 1, substitute by distance()). */
function align(a: readonly DomNode[], b: readonly DomNode[]): Step[] {
  const n = a.length
  const m = b.length
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  const at = (i: number, j: number) => cost[i]![j]!
  for (let i = 1; i <= n; i++) cost[i]![0] = i
  for (let j = 1; j <= m; j++) cost[0]![j] = j
  const d: number[][] = Array.from({ length: n }, () => new Array<number>(m).fill(0))
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) d[i]![j] = distance(a[i]!, b[j]!)
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i]![j] = Math.min(at(i - 1, j - 1) + d[i - 1]![j - 1]!, at(i - 1, j) + 1, at(i, j - 1) + 1)
    }
  }
  const steps: Step[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && at(i, j) === at(i - 1, j - 1) + d[i - 1]![j - 1]!) {
      steps.push({ kind: 'pair', i: i - 1, j: j - 1 })
      i--
      j--
    } else if (i > 0 && at(i, j) === at(i - 1, j) + 1) {
      steps.push({ kind: 'missing', i: i - 1 })
      i--
    } else {
      steps.push({ kind: 'extra', j: j - 1 })
      j--
    }
  }
  return steps.reverse()
}

/**
 * Differences between two snapshots, as readable one-liners with element paths. Children are
 * aligned (so one missing child is reported once, not as a shift of all its siblings), and a
 * visibility change is reported on the highest element only.
 */
export function diffSnapshots(a: DomNode, b: DomNode, options: DiffOptions = {}): DomDifference[] {
  const [la, lb] = options.labels ?? ['a', 'b']
  const limit = options.limit ?? 500
  const out: DomDifference[] = []
  const add = (path: string, kind: DifferenceKind, what: string, av?: unknown, bv?: unknown, name?: string) => {
    if (out.length >= limit) return
    out.push({ path, kind, ...(name !== undefined ? { name } : {}), a: av, b: bv, message: `${path} ${what}` })
  }

  const compare = (x: DomNode, y: DomNode, path: string, visibilityReported: boolean) => {
    if (out.length >= limit) return
    if (x.tag !== y.tag) add(path, 'tag', `tag: ${x.tag} → ${y.tag}`, x.tag, y.tag)
    if ((x.id ?? '') !== (y.id ?? '')) add(path, 'id', `id: ${quote(x.id)} → ${quote(y.id)}`, x.id, y.id)
    const cx = x.classes ?? []
    const cy = y.classes ?? []
    const onlyX = cx.filter((c) => !cy.includes(c))
    const onlyY = cy.filter((c) => !cx.includes(c))
    if (onlyX.length || onlyY.length) {
      const change = [...onlyX.map((c) => `-${c}`), ...onlyY.map((c) => `+${c}`)].join(' ')
      add(path, 'class', `class: ${change}`, cx, cy)
    }
    const attrNames = [...new Set([...Object.keys(x.attrs ?? {}), ...Object.keys(y.attrs ?? {})])].sort()
    for (const name of attrNames) {
      const av = x.attrs?.[name]
      const bv = y.attrs?.[name]
      if (av !== bv) add(path, 'attribute', `[${name}]: ${quote(av)} → ${quote(bv)}`, av, bv, name)
    }
    if ((x.text ?? '') !== (y.text ?? '')) add(path, 'text', `text: ${quote(x.text ?? '')} → ${quote(y.text ?? '')}`, x.text, y.text)
    let reported = visibilityReported
    if (x.visible !== y.visible && !visibilityReported) {
      add(path, 'visible', `visible: ${x.visible} → ${y.visible}`, x.visible, y.visible)
      reported = true
    }
    if (!!x.inert !== !!y.inert) add(path, 'inert', `inert: ${!!x.inert} → ${!!y.inert}`, !!x.inert, !!y.inert)
    for (const name of [...new Set([...Object.keys(x.styles ?? {}), ...Object.keys(y.styles ?? {})])].sort()) {
      const av = x.styles?.[name]
      const bv = y.styles?.[name]
      if (av !== bv) add(path, 'style', `style ${name}: ${quote(av)} → ${quote(bv)}`, av, bv, name)
    }
    for (const name of [...new Set([...Object.keys(x.props ?? {}), ...Object.keys(y.props ?? {})])].sort()) {
      const av = x.props?.[name]
      const bv = y.props?.[name]
      if (av !== bv) add(path, 'property', `.${name}: ${quote(av)} → ${quote(bv)}`, av, bv, name)
    }
    if ((x.truncated ?? 0) !== (y.truncated ?? 0)) add(path, 'truncated', `uncompared children: ${x.truncated ?? 0} → ${y.truncated ?? 0}`, x.truncated, y.truncated)

    const labelsX = childLabels(x.children)
    const labelsY = childLabels(y.children)
    for (const step of align(x.children, y.children)) {
      if (step.kind === 'pair') {
        compare(x.children[step.i]!, y.children[step.j]!, `${path} > ${labelsX[step.i]}`, reported)
      } else if (step.kind === 'missing') {
        const node = x.children[step.i]!
        add(`${path} > ${labelsX[step.i]}`, 'missing', `missing in ${lb}: ${describe(node)}`, node, undefined)
      } else {
        const node = y.children[step.j]!
        add(`${path} > ${labelsY[step.j]}`, 'extra', `extra in ${lb} (not in ${la}): ${describe(node)}`, undefined, node)
      }
    }
  }

  compare(a, b, label(a), false)
  return out
}

/** The differences as a numbered report. */
export function formatDifferences(differences: readonly DomDifference[], options: { labels?: readonly [string, string]; max?: number } = {}): string {
  const [la, lb] = options.labels ?? ['a', 'b']
  const max = options.max ?? 40
  const lines = differences.slice(0, max).map((d, i) => `  ${String(i + 1).padStart(3)}. ${d.message}`)
  if (differences.length > max) lines.push(`  … and ${differences.length - max} more (see the attached diff)`)
  return [`(${la} → ${lb}; class: -only in ${la} +only in ${lb})`, ...lines].join('\n')
}

export interface RegionParityOptions extends SnapshotOptions {
  /** A different selector for the app side; default: the same selector. */
  appSelector?: string | Locator
  /** Names in messages. Default ['legacy', 'app']. */
  labels?: readonly [string, string]
  /** Use expect.soft. */
  soft?: boolean
  /** Differences listed in the message. Default 40 (all are attached). */
  maxReported?: number
}

/**
 * Asserts that `selector` snapshots the same in both apps. On failure the message lists the
 * differences; both snapshots and the full list are attached to the test.
 */
export async function expectRegionParity(
  legacy: Page | Frame,
  app: Page | Frame,
  selector: string | Locator,
  options: RegionParityOptions = {},
): Promise<DomDifference[]> {
  const labels = options.labels ?? (['legacy', 'app'] as const)
  const [snapA, snapB] = await Promise.all([
    snapshotRegion(legacy, selector, options),
    snapshotRegion(app, options.appSelector ?? selector, options),
  ])
  const differences = diffSnapshots(snapA, snapB, { labels })
  if (differences.length) {
    const info = test.info()
    const name = `region ${String(selector)}`
    await info.attach(`${name} (${labels[0]}).json`, { body: JSON.stringify(snapA, null, 2), contentType: 'application/json' })
    await info.attach(`${name} (${labels[1]}).json`, { body: JSON.stringify(snapB, null, 2), contentType: 'application/json' })
    await info.attach(`${name} differences.txt`, { body: differences.map((d) => d.message).join('\n'), contentType: 'text/plain' })
  }
  const message = `Region ${String(selector)} differs between ${labels[0]} and ${labels[1]} (${differences.length} difference${differences.length === 1 ? '' : 's'})\n${formatDifferences(differences, { labels, max: options.maxReported })}`
  const assertion = options.soft ? expect.soft : expect
  assertion(differences.length, message).toBe(0)
  return differences
}
