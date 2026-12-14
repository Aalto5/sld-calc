/**
 * Legacy formatRecipe markup (nexus/app.js:823) for the checklist: 'rows' is the 조합법 tab
 * (useChecklistRows), 'badges' the final-goal block. Each legacy text node is one string here,
 * translated on its own as the legacy DOM translator did.
 */
import type { RecipePartRow, RecipeRow, RecipeRows } from '~/domain/checklist'
import { useDataText } from '~/i18n/data-text'
import { useMessages } from '~/i18n/messages'
import { checklistMessages } from './messages'

export type RecipeMode = 'rows' | 'badges'

export function RecipeRowsView({ rows, mode }: { rows: RecipeRows; mode: RecipeMode }) {
  const t = useMessages(checklistMessages)
  if (rows.kind === 'empty') return <div className="recipe-empty-msg">{t('noRecipe')}</div>
  return (
    <>
      <div className="recipe-vertical">
        {rows.rows.map((row, index) => (
          <RecipeRowView key={index} row={row} mode={mode} />
        ))}
      </div>
      {rows.specialConditions.length > 0 && (
        <div className="tsc-wrap">
          {rows.specialConditions.map((item) => (
            // Raw HTML from the 특수조건 config (trusted data; absent today).
            <div key={item.id} className="tsc-item" dangerouslySetInnerHTML={{ __html: item.html }} />
          ))}
        </div>
      )}
    </>
  )
}

function RecipeRowView({ row, mode }: { row: RecipeRow; mode: RecipeMode }) {
  const t = useMessages(checklistMessages)
  const dataText = useDataText()
  if (row.kind === 'muted') return <div className="recipe-token-muted">{dataText(row.text)}</div>
  if (row.stacked) {
    return (
      <div className={`recipe-badge recipe-badge-stacked ${row.tagClass}`} style={row.color ? { color: row.color } : undefined}>
        <span className="recipe-badge-identity">
          {row.grade && <span className="d-reason-grade">{dataText(row.grade)}</span>}
          <span className="recipe-badge-name">{dataText(row.name)}</span>
        </span>
        <div className="recipe-badge-main">
          <div className="recipe-badge-conditions">
            {row.stacked.map((line, index) => (
              <span key={index} className="badge-cond">
                {dataText(line)}
              </span>
            ))}
          </div>
          <span className="badge-qty">{`×${row.qty}`}</span>
        </div>
      </div>
    )
  }
  const tool = row.tool && <span className="tool-badge">{t('toolBadge')}</span>
  if (mode === 'rows') {
    return (
      <div className={`d-recipe-row ${row.tagClass}`}>
        <span className="d-reason-grade">{row.grade ? dataText(row.grade) : t('unknownGrade')}</span>
        <span className="d-reason-main">
          {dataText(row.name)}
          {tool}
          <RecipeCondition row={row} />
        </span>
        <span className="d-reason-qty">{`×${row.qty}`}</span>
      </div>
    )
  }
  return (
    <div className={`recipe-badge ${row.tagClass}`} style={row.color ? { color: row.color } : undefined}>
      {row.grade && <span className="d-reason-grade">{dataText(row.grade)}</span>}
      <span className="recipe-badge-name">{dataText(row.name)}</span>
      {tool}
      <span className="badge-qty-wrap">
        <RecipeCondition row={row} />
        <span className="badge-qty">{`×${row.qty}`}</span>
      </span>
    </div>
  )
}

function RecipeCondition({ row }: { row: RecipePartRow }) {
  const t = useMessages(checklistMessages)
  const dataText = useDataText()
  if (!row.cond) return null
  if (row.cond.kind === 'special') return <span className="badge-special-cond">{t('specialCondition')}</span>
  return <span className="badge-cond">{dataText(row.cond.text)}</span>
}
