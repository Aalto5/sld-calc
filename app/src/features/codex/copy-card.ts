/**
 * 유닛 정보 복사 (legacy copyUnitCard, getUnitCardCopyText and copyUnitTextFallback,
 * nexus/app.js 1559–1615). The text is read back from the rendered card, as legacy did, so
 * it is whatever the card shows (English names in English), and is then passed whole through
 * the data translator (legacy nexusI18n.translate) for the Korean joiners ('조합: ').
 */

const read = (element: Element | null | undefined): string =>
  String((element as HTMLElement | null)?.innerText || element?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()

/** The clipboard text of a rendered .unit-card (legacy getUnitCardCopyText). */
export function getUnitCardCopyText(card: Element): string {
  const name = read(card.querySelector('.uc-name-row'))
  const grade = read(card.querySelector('.uc-meta-row .gtag'))
  const notes = [...card.querySelectorAll('.uc-note')]
    .map(read)
    .filter(Boolean)
    .map((text) => text.replace(/^([^:]+?)\s*:\s*/, '$1: '))
  const recipe = [...card.querySelectorAll('.uc-recipe-area .recipe-vertical > *')]
    .map((row) => {
      const unitName = read(row.querySelector('.recipe-badge-name'))
      if (!unitName) return read(row)
      const rowGrade = read(row.querySelector('.d-reason-grade'))
      const tool = read(row.querySelector('.tool-badge'))
      const conditions = [...row.querySelectorAll('.badge-cond')].map(read).filter(Boolean)
      if (row.querySelector('.badge-special-cond')) conditions.push('특수조건')
      const quantity = read(row.querySelector('.badge-qty'))
      return [`${rowGrade ? '[' + rowGrade + '] ' : ''}${unitName}${conditions.length ? '(' + conditions.join(' · ') + ')' : ''}`, tool, quantity]
        .filter(Boolean)
        .join(' ')
    })
    .filter(Boolean)
  const special = [...card.querySelectorAll('.uc-recipe-area .tsc-item')].map(read).filter(Boolean)
  return [
    `${grade ? '[' + grade + '] ' : ''}${name}`,
    ...notes,
    ...(recipe.length ? ['조합: ' + recipe.join(' + ')] : []),
    ...(special.length ? ['특수 조건: ' + special.join(' / ')] : []),
  ]
    .join(' · ')
    .replace(/⇄/g, '↔')
}

/** Legacy copyUnitTextFallback: a hidden textarea and execCommand('copy'), focus restored. */
export function copyTextFallback(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.tabIndex = -1
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;'
  document.body.appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } finally {
    field.remove()
    previousFocus?.focus?.({ preventScroll: true })
  }
}

/** Copies with the clipboard API in secure contexts, else (or on failure) the fallback. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text)
        return true
      } catch {
        return copyTextFallback(text)
      }
    }
    return copyTextFallback(text)
  } catch {
    return false
  }
}
