// ratelimit.test.ts — the sign-in lockout's memory (ratelimit.ts): 8 failures lock
// that address and login for 15 minutes; a long list of failures (5,000+, a
// password-guessing run) drops the stale ones instead of growing for ever.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { assertNotLocked, clearFailures, recordFailure } from '../src/ratelimit.ts'

afterEach(() => { vi.useRealTimers() })

describe('the sign-in lockout', () => {
  test('8 failures lock that address and login; a success clears them', () => {
    for (let i = 0; i < 7; i++) recordFailure('10.1.1.1', 'arta@d.test')
    expect(() => assertNotLocked('10.1.1.1', 'arta@d.test')).not.toThrow()
    recordFailure('10.1.1.1', 'ARTA@d.test')                         // the same login, whatever the case
    expect(() => assertNotLocked('10.1.1.1', 'arta@d.test')).toThrow(/Too many failed attempts/)
    expect(() => assertNotLocked('10.1.1.2', 'arta@d.test')).not.toThrow()
    clearFailures('10.1.1.1', 'arta@d.test')
    expect(() => assertNotLocked('10.1.1.1', 'arta@d.test')).not.toThrow()
  })

  test('a long list drops what is older than 15 minutes; a lockout ends with its window', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-03T08:00:00Z'))
    for (let i = 0; i < 5000; i++) recordFailure(`10.0.${i >> 8}.${i & 255}`, 'guess@d.test')
    for (let i = 0; i < 8; i++) recordFailure('10.9.9.9', 'blerta@d.test')
    expect(() => assertNotLocked('10.9.9.9', 'blerta@d.test')).toThrow(/Try again in 15 minutes/)
    vi.setSystemTime(new Date('2026-11-03T08:16:00Z'))
    recordFailure('10.9.9.10', 'new@d.test')                          // over 5,000: the stale ones go
    expect(() => assertNotLocked('10.9.9.9', 'blerta@d.test')).not.toThrow()
    // A new run of failures starts counting from one again.
    for (let i = 0; i < 7; i++) recordFailure('10.9.9.9', 'blerta@d.test')
    expect(() => assertNotLocked('10.9.9.9', 'blerta@d.test')).not.toThrow()
  })
})
