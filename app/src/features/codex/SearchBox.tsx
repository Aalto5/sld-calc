/**
 * div.left-search-wrap (legacy setupSearchEngine): the command input, its suggestion listbox
 * and 실행.
 *
 * The listbox mirrors legacy's DOM state: options are only rebuilt on input (or an arrow key
 * while closed), closing hides them without removing them, and the aria-selected flag of the
 * last highlighted option stays until the next rebuild.
 */
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState, type KeyboardEvent } from 'react'
import { applySuggestion, getSearchSuggestions, normalizeSavedId, type Unit } from '~/domain'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { useNexusContext, useNexusStore } from '~/state/nexus-store'
import { setSearchValue, useCodexUi, useSearchValue } from './codex-state'
import { codexMessages } from './messages'

interface ListState {
  /** The options in the DOM (legacy keeps them while hidden). */
  readonly options: readonly Unit[]
  readonly hidden: boolean
  /** Legacy activeIndex: -1 when nothing is highlighted. */
  readonly active: number
  /** The option still carrying aria-selected="true" (closing does not reset it). */
  readonly selected: number
}

const OPTION_ID = 'unit-search-option-'

const CLOSED: ListState = { options: [], hidden: true, active: -1, selected: -1 }

/** Navigates to the unit board after a command that asked for it (legacy switchLayout('unitboard')). */
export function useSwitchToUnitboard(): () => void {
  const navigate = useNavigate()
  return () => {
    void navigate({ to: '/' })
  }
}

export function SearchBox() {
  const store = useNexusStore()
  const ctx = useNexusContext()
  const ui = useCodexUi()
  const value = useSearchValue()
  const t = useMessages(codexMessages)
  const dt = useDataText()
  const switchToUnitboard = useSwitchToUnitboard()
  const input = useRef<HTMLInputElement>(null)
  const [list, setList] = useState<ListState>(CLOSED)

  const close = () => setList((prev) => (prev.hidden && prev.active === -1 ? prev : { ...prev, hidden: true, active: -1 }))

  // Legacy renderSuggestions: an empty query closes the list and keeps the old options.
  const render = (inputValue: string): ListState => {
    const query = normalizeSavedId(inputValue.slice(inputValue.lastIndexOf('/') + 1).split('*', 1)[0])
    if (!query) return { ...list, hidden: true, active: -1 }
    const matches = getSearchSuggestions(ctx.cat, inputValue, ctx.translate)
    return { options: matches, hidden: matches.length === 0, active: -1, selected: -1 }
  }

  const pick = (unit: Unit) => {
    // The option as displayed (English names in English), as legacy read option.textContent.
    setSearchValue(ui, applySuggestion(input.current?.value ?? value, dt(unit.name)))
    setList((prev) => ({ ...prev, hidden: true, active: -1 }))
  }

  const run = () => {
    const result = store.actions.runCommand(input.current?.value ?? value)
    if (result.clearInput) setSearchValue(ui, '')
    if (result.switchToUnitboard) switchToUnitboard()
    close()
    input.current?.blur()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      if (list.hidden) {
        // Legacy's page-level Escape blurs the search input (the event still reaches the page).
        event.currentTarget.blur()
        return
      }
      // Only closes the list: the page's Escape handling (blur, presets) waits for the next press.
      event.stopPropagation()
      close()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const current = list.hidden ? render(event.currentTarget.value) : list
      if (current.hidden) {
        if (current !== list) setList(current)
        return
      }
      event.preventDefault()
      const last = current.options.length - 1
      const active =
        event.key === 'ArrowDown' ? Math.min(last, current.active + 1) : current.active < 0 ? last : Math.max(0, current.active - 1)
      setList({ ...current, active, selected: active })
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const option = !list.hidden && list.active >= 0 ? list.options[list.active] : undefined
      if (option) pick(option)
      else run()
    }
  }

  return (
    <div className="left-search-wrap" role="search">
      <div className="search-row">
        <div className="search-field">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            ref={input}
            type="text"
            id="unitSearchInput"
            className="search-input"
            placeholder={t('searchPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            aria-label={t('searchLabel')}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="unitSearchSuggestions"
            aria-expanded={list.hidden ? 'false' : 'true'}
            aria-activedescendant={list.active >= 0 ? `${OPTION_ID}${list.active}` : undefined}
            value={value}
            onChange={(event) => {
              setSearchValue(ui, event.currentTarget.value)
              setList(render(event.currentTarget.value))
            }}
            onBlur={close}
            onKeyDown={onKeyDown}
          />
        </div>
        <button type="button" id="btnRunUnitSearch" className="search-run-btn" title={t('searchRunTitle')} onClick={run}>
          {t('searchRun')}
        </button>
      </div>
      <div
        id="unitSearchSuggestions"
        className="search-suggestions"
        role="listbox"
        aria-label={t('suggestionsLabel')}
        hidden={list.hidden}
        // Keeps the focus in the input while an option is picked.
        onPointerDown={(event) => event.preventDefault()}
        onClick={(event) => {
          const option = (event.target as Element).closest('[role="option"]')
          const unit = option ? list.options[Number(option.id.slice(OPTION_ID.length))] : undefined
          if (unit) pick(unit)
        }}
      >
        {list.options.map((unit, index) => (
          <div id={`${OPTION_ID}${index}`} role="option" aria-selected={index === list.selected ? 'true' : 'false'} key={unit.id}>
            {dt(unit.name)}
          </div>
        ))}
      </div>
    </div>
  )
}
