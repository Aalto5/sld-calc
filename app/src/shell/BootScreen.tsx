/**
 * Boot screen shown until the app is ready (and in the prerendered shell). With `code` it
 * shows a legacy-style error ("실행 오류 · E1003" / "연결 오류 · S1001") and a copy button.
 * PLACEHOLDER — completed by the shell agent (copy button, English text).
 */
export function BootScreen({ code }: { code?: string }) {
  return (
    <div id="nexusBootScreen" aria-live="polite" data-error={code}>
      <div className="boot-card">
        <div className="boot-title">개복디 넥서스</div>
        <div className="boot-line" aria-hidden="true" hidden={!!code} />
        <div className="boot-desc">{code ? `${code === 'S1001' ? '연결 오류' : '실행 오류'} · ${code}` : '준비 중입니다.'}</div>
        <div className="boot-credit">by VAERON</div>
      </div>
    </div>
  )
}
