/**
 * Legacy fit() of bindProfileEditor (player.js:146-158): the handle (or auth state) is shrunk
 * first until it fits whole, then the name down to 10 px at most; a name still too long keeps
 * its ellipsis and title. Sizes are found by bisection to a quarter pixel.
 */
export function fitPlayerSummary(summary: HTMLElement): void {
  if (summary.hidden || !summary.getClientRects().length) return
  const name = summary.querySelector('[data-player-name]')
  const suffix = summary.querySelector('[data-player-suffix]')
  const texts = [suffix?.querySelector('strong') ?? null, name?.querySelector('span') ?? null]
  for (const text of texts) text?.style.removeProperty('font-size')
  for (const [i, text] of texts.entries()) {
    if (!text) continue
    const natural = parseFloat(getComputedStyle(text).fontSize)
    const minimum = i === 0 ? 1 : Math.min(10, natural)
    if (!Number.isFinite(natural) || !text.clientWidth || text.scrollWidth <= text.clientWidth || natural <= minimum) continue
    let low = minimum
    let high = natural
    while (high - low > 0.25) {
      const size = (low + high) / 2
      text.style.fontSize = `${size}px`
      if (text.scrollWidth > text.clientWidth) high = size
      else low = size
    }
    text.style.fontSize = `${Math.floor(low * 4) / 4}px`
  }
}
