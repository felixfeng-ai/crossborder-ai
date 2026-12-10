import { describe, expect, it } from 'vitest'
import {
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from './passwordPolicy'

describe('password policy', () => {
  it('rejects passwords shorter than the production minimum', () => {
    expect(validateNewPassword('short')).toContain(String(PASSWORD_MIN_LENGTH))
  })

  it('rejects mismatched confirmation', () => {
    expect(
      validateNewPassword(
        'A-secure-password-8!',
        'A-secure-password-9!',
      ),
    ).toBe('两次输入的密码不一致')
  })

  it('accepts a valid confirmed password', () => {
    expect(
      validateNewPassword(
        'A-secure-password-8!',
        'A-secure-password-8!',
      ),
    ).toBeNull()
  })
})
