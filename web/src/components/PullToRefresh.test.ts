import { describe, expect, it } from 'vitest'
import { pullDistance } from './PullToRefresh'

describe('pullDistance', () => {
  it('não anda subindo', () => expect(pullDistance(-30)).toBe(0))
  it('anda metade do dedo', () => expect(pullDistance(100)).toBe(50))
  it('tem teto', () => expect(pullDistance(1000)).toBe(110))
})
