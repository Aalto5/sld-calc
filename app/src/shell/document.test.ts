import { describe, expect, it } from 'vitest'
import { pivotColumns } from './document'

describe('pivotColumns', () => {
  it('gives 4 columns on 4K and 3 on 1440p portrait desktops (legacy updatePivotColumns)', () => {
    expect(pivotColumns({ width: 2160, height: 3840 }, 1, true)).toBe('4')
    expect(pivotColumns({ width: 1080, height: 1920 }, 2, true)).toBe('4')
    expect(pivotColumns({ width: 1440, height: 2560 }, 1, true)).toBe('3')
    expect(pivotColumns({ width: 1080, height: 1920 }, 1, true)).toBe('')
  })

  it('needs a portrait screen and a fine pointer', () => {
    expect(pivotColumns({ width: 3840, height: 2160 }, 1, true)).toBe('')
    expect(pivotColumns({ width: 2160, height: 3840 }, 1, false)).toBe('')
  })

  it('treats a missing pixel ratio as 1', () => {
    expect(pivotColumns({ width: 1440, height: 2560 }, 0, true)).toBe('3')
  })
})
