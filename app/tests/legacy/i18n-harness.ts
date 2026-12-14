/**
 * Runs the legacy translator (repo root common/i18n-en.js + common/i18n.js) in a Node VM with
 * minimal DOM stubs, for differential tests of src/i18n/engine.ts.
 *
 * common/i18n.js is one IIFE, so the harness patches its tail (in memory only) to expose the
 * internal translate() — the function behind text nodes, attributes, alert/confirm/prompt and
 * nexusI18n.translate — plus `eval(code)`, a direct eval inside the IIFE that can read or
 * change any closure binding (text, words, patterns, cache, misses, ...):
 *
 *   const legacy = loadLegacyI18n()                  // English, real dictionary
 *   legacy.translate('유닛 보드')                     // 'Unit Board'
 *   legacy.api.translate('유닛 보드')                 // window.nexusI18n (follows the language)
 *   legacy.eval('cache.size')
 *   loadLegacyI18n({ dictionary: { text: { ... }, patterns: [...] } })   // synthetic dictionary
 *   loadLegacyI18n({ lang: 'ko' })                   // Korean: nexusI18n.translate is the identity
 *
 * With `lang: 'en'` (stored `nexusLanguage`) the legacy boot path compiles the dictionary
 * synchronously, as in the browser once common/i18n-en.js has loaded.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')

export interface LegacyDictionaryInput {
  text?: Record<string, string>
  patterns?: [string, string][]
}

/** window.nexusI18n of the legacy page (VM realm). */
export interface LegacyI18nApi {
  readonly lang: 'ko' | 'en'
  /** translate() in English, the identity in Korean. */
  translate(value: unknown): unknown
  missing(): string[]
  setLanguage(next: string, options?: { skipStore?: boolean }): Promise<string>
}

export interface LegacyI18n {
  /** The internal translate(): what every text node, attribute and dialog gets in English. */
  translate(value: string): string
  api: LegacyI18nApi
  /**
   * Resolves once the boot has settled. The English boot finishes its language switch in a
   * promise callback, which would undo a switch to Korean made before it ran.
   */
  ready: Promise<void>
  /** Direct eval inside the legacy IIFE: any closure binding is in scope. */
  eval(code: string): any
  /** The fake localStorage. */
  storage: Map<string, string>
  /** The VM context (window). */
  context: vm.Context
}

const I18N_TAIL = '    else bindButton();\n})();'

function makeStubs(storage: Map<string, string>) {
  const classList = { add() {}, remove() {}, toggle() {}, contains: () => false }
  // The English boot walks documentElement once (translateTree) and starts an observer.
  const documentElement = {
    nodeType: 1,
    lang: 'ko',
    classList,
    closest: () => null,
    matches: () => false,
    hasAttribute: () => false,
    getAttribute: () => null,
    setAttribute() {},
  }
  const document = {
    readyState: 'complete',
    documentElement,
    head: { appendChild() {} },
    getElementById: () => null,
    addEventListener() {},
    createElement: () => ({}),
    createTreeWalker: () => ({ nextNode: () => null }),
  }
  const context: Record<string, any> = {
    console,
    document,
    localStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: unknown) => void storage.set(k, String(v)),
      removeItem: (k: string) => void storage.delete(k),
    },
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    Event: class {},
    CustomEvent: class {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
  }
  context.window = context
  return context
}

/**
 * Boots the legacy translator. `dictionary` replaces common/i18n-en.js (it is defined in the
 * VM as an object literal, as the real file does).
 */
export function loadLegacyI18n(options: { lang?: 'ko' | 'en'; dictionary?: LegacyDictionaryInput } = {}): LegacyI18n {
  const storage = new Map<string, string>([['nexusLanguage', options.lang ?? 'en']])
  const context = vm.createContext(makeStubs(storage))
  const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')

  if (options.dictionary) {
    vm.runInContext(`window.NEXUS_I18N_EN = ${JSON.stringify(options.dictionary)};`, context, { filename: 'synthetic-i18n-en.js' })
  } else {
    vm.runInContext(read('common/i18n-en.js'), context, { filename: 'common/i18n-en.js' })
  }

  let source = read('common/i18n.js')
  if (!source.includes(I18N_TAIL)) throw new Error('legacy i18n harness: common/i18n.js tail changed; update I18N_TAIL')
  source = source.replace(
    I18N_TAIL,
    `    else bindButton();
    window.__i18n = { translate: translate, eval: function (code) { return eval(code); } };
})();`,
  )
  vm.runInContext(source, context, { filename: 'common/i18n.js' })

  const internals = (context as any).__i18n as { translate(value: string): string; eval(code: string): any }
  // A macrotask runs after every microtask the boot queued.
  const ready = new Promise<void>((resolve) => setTimeout(resolve, 0))
  return { translate: internals.translate, api: (context as any).nexusI18n, ready, eval: internals.eval, storage, context }
}

/** How often each branch of the legacy pure path ran; see traceLegacyI18n. */
export interface LegacyI18nTrace {
  /** translateCore found the whole string in `text`. */
  exact: number
  /** 만/억/조 amounts were rewritten. */
  numeric: number
  /** Successful matches per pattern source (each one decides the output). */
  patterns: Record<string, number>
  /** translatePieces split at each SPLITTERS level (0: " · ", 1: sentences, ... 4: brackets). */
  split: number[]
  /** A number was stripped from either end (EDGE_NUMBER). */
  edgeNumber: number
  /** translateWords ran. */
  words: number
  /** ...because the recursion passed depth 8. */
  depthLimit: number
  /** Word hits: exact single word, word after dropping a particle, multi-word phrase. */
  wordHit: number
  particleHit: number
  phraseHit: number
}

/**
 * Counts which branches of the legacy translation run, by wrapping closure bindings in place
 * (outputs stay the same). Returns a snapshot function. Tests use it to prove that a corpus
 * really exercises every branch, so output parity on it means something.
 */
export function traceLegacyI18n(legacy: LegacyI18n): () => LegacyI18nTrace {
  legacy.eval(`(function () {
    var t = window.__i18nTrace = { exact: 0, numeric: 0, patterns: {}, split: SPLITTERS.map(function () { return 0; }),
      edgeNumber: 0, words: 0, depthLimit: 0, wordHit: 0, particleHit: 0, phraseHit: 0 };
    var core = translateCore;
    translateCore = function (value, depth) {
      if (HANGUL.test(value)) {
        if (text.has(value)) t.exact++;
        else if (depth > 8) t.depthLimit++;
      }
      return core(value, depth);
    };
    var numbers = formatKoreanNumbers;
    formatKoreanNumbers = function (value) { var out = numbers(value); if (out !== value) t.numeric++; return out; };
    // Compiled patterns are the dictionary patterns stably sorted by literal length.
    var sources = (window.NEXUS_I18N_EN.patterns || []).map(function (pair) {
      return { source: pair[0], weight: pair[0].replace(/\\{\\d+\\}/g, '').length };
    }).sort(function (a, b) { return b.weight - a.weight; });
    patterns.forEach(function (pattern, index) {
      var key = sources[index].source;
      if (sources[index].weight !== pattern.weight) throw new Error('trace: pattern order mismatch at ' + index);
      t.patterns[key] = 0;
      pattern.re.exec = function (value) { var m = RegExp.prototype.exec.call(this, value); if (m) t.patterns[key]++; return m; };
    });
    SPLITTERS = SPLITTERS.map(function (splitter, level) {
      return function (value) {
        var parts = typeof splitter === 'function' ? splitter(value) : value.split(splitter);
        if (parts.length >= 2) t.split[level]++;
        return parts;
      };
    });
    EDGE_NUMBER.exec = function (value) { var m = RegExp.prototype.exec.call(this, value); if (m) t.edgeNumber++; return m; };
    var wordsFn = translateWords;
    translateWords = function (value) { t.words++; return wordsFn(value); };
    var lookup = lookupWord;
    lookupWord = function (word) {
      var hit = lookup(word);
      if (hit !== undefined) { if (words.has(word)) t.wordHit++; else t.particleHit++; }
      return hit;
    };
    var get = words.get.bind(words);
    words.get = function (key) { var hit = get(key); if (hit !== undefined && key.indexOf(' ') !== -1) t.phraseHit++; return hit; };
  })()`)
  return () => JSON.parse(JSON.stringify((legacy.context as any).__i18nTrace)) as LegacyI18nTrace
}
