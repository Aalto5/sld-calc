/**
 * Every shell message's English text must be what the legacy DOM translator makes of its Korean
 * text, so the English header, menus, boot screens and toasts read exactly like legacy's.
 */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '~/i18n/engine'
import { formatMessage } from '~/i18n/messages'
import { loadLegacyDictionary } from '../../vite/nexus-legacy'
import { LANGUAGE_BUTTON, SHELL_MESSAGE_SAMPLES, shellMessages, type ShellMessageKey } from './messages'

const dictionary = loadLegacyDictionary(path.resolve(import.meta.dirname, '../../..'))
const translate = createTranslator(dictionary)

describe('shellMessages', () => {
  const keys = Object.keys(shellMessages) as ShellMessageKey[]

  it.each(keys)('%s: en is the legacy translation of ko', (key) => {
    const entry = shellMessages[key]
    const params = SHELL_MESSAGE_SAMPLES[key]
    if (/\{\w+\}/.test(entry.ko)) expect(params, `${key} needs sample params`).toBeDefined()
    const ko = formatMessage(entry.ko, params)
    expect(formatMessage(entry.en, params)).toBe(translate(ko))
  })

  it('translates the preset label with a Korean status the way legacy does', () => {
    // Legacy translated '프리셋 · <description>' as a whole; the host gets the translated title.
    const description = '저장된 프리셋이 없습니다.'
    expect(translate(`프리셋 · ${description}`)).toBe(formatMessage(shellMessages.presetWithStatus.en, { title: translate(description) }))
  })

  it('keeps the language button outside the translator', () => {
    expect(LANGUAGE_BUTTON.ko.label).toBe('View in English')
    expect(LANGUAGE_BUTTON.en.label).toBe('한국어로 보기')
  })
})
