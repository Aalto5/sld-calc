import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import dictionary from 'virtual:nexus-legacy/i18n-en'
import { apiMessages } from './messages'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const legacySources = ['common/player.js', 'common/feedback.js', 'build/hall.js', 'common/admin.js'].map((file) =>
  fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'),
)
/** Texts this layer adds (legacy showed browser texts there); no legacy source or dictionary entry. */
const NEW_TEXTS = new Set(['serverTimeout', 'requestCancelled'])

describe('apiMessages against the legacy sources and dictionary', () => {
  it('uses the legacy Korean texts verbatim', () => {
    for (const [key, { ko }] of Object.entries(apiMessages)) {
      if (NEW_TEXTS.has(key)) continue
      // `{name}` placeholders stand for template parts: every literal piece must be in the source.
      const pieces = ko.split(/\{\w+\}/).flatMap((piece) => piece.split('\n')).filter(Boolean)
      for (const piece of pieces) {
        expect(
          legacySources.some((source) => source.includes(piece)),
          `${key}: "${piece}"`,
        ).toBe(true)
      }
    }
  })

  it('uses the legacy English translations', () => {
    const patterns = new Map(dictionary.patterns.map(([ko, en]) => [ko, en]))
    for (const [key, { ko, en }] of Object.entries(apiMessages)) {
      if (NEW_TEXTS.has(key)) continue
      if (!/\{\w+\}/.test(ko)) {
        expect(dictionary.text[ko], key).toBe(en)
        continue
      }
      // Legacy patterns number their parts ({0}, {1}) and normalize line breaks to spaces.
      let index = 0
      const names: string[] = []
      const legacyKo = ko.replace(/\{(\w+)\}/g, (_match, name: string) => (names.push(name), `{${index++}}`)).replace(/\n/g, ' ')
      const legacyEn = patterns.get(legacyKo)
      expect(legacyEn, key).toBeDefined()
      expect(legacyEn?.replace(/\{(\d+)\}/g, (_match, n: string) => `{${names[Number(n)]}}`), key).toBe(en)
    }
  })
})
