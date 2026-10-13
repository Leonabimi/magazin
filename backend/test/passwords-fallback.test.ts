// passwords-fallback.test.ts — on Node without crypto.argon2Sync (before 24.7)
// the server still starts, hashes with bcrypt, and does not churn re-hashes.
import { describe, test, expect, vi } from 'vitest'

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  return { ...real, argon2Sync: undefined }
})

const { HAS_ARGON2, hashPassword, verifyPassword, needsRehash } = await import('../src/auth.ts')

describe('password hashing without Argon2', () => {
  test('the module loads and falls back to bcrypt', () => {
    expect(HAS_ARGON2).toBe(false)
    const h = hashPassword('correct horse')
    expect(h.startsWith('$2')).toBe(true)
    expect(verifyPassword('correct horse', h)).toBe(true)
    expect(verifyPassword('wrong horse', h)).toBe(false)
    expect(needsRehash(h)).toBe(false)
  })

  test('Argon2id hashes cannot be checked, so they are refused rather than crashing', () => {
    const h = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHRzYWx0c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g'
    expect(verifyPassword('anything', h)).toBe(false)
  })
})
