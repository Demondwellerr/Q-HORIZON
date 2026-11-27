import { expect, test } from 'vitest'
import { apiDetail } from './session'

test('renders validation errors without exposing credentials or raw response data', () => {
  expect(apiDetail({ detail: [{ msg: 'Password is too short', input: 'secret' }] }, 'Try again'))
    .toBe('Password is too short')
  expect(apiDetail({ detail: 'Session expired' }, 'Try again')).toBe('Session expired')
  expect(apiDetail(null, 'Try again')).toBe('Try again')
})
