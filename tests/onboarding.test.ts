import { expect, it } from 'vitest'
import { parseStudentCsv } from '../src/features/onboarding/csv'
import { localBackendAllowed } from '../src/features/onboarding/client'
import { verificationFileStatus } from '../supabase/functions/_shared/verification-file.mjs'

it('preserves admission number leading zeros and supports quoted CSV fields', () => {
  expect(
    parseStudentCsv('Name,Email,Admission Number\n"Student, Example",student@example.test,00012'),
  ).toEqual([
    { name: 'Student, Example', email: 'student@example.test', admissionNumber: '00012', unitId: '' },
  ])
})

it('rejects malformed or unsupported CSV schemas', () => {
  expect(() =>
    parseStudentCsv('Name,Email,Admission Number,Email\nA,a@example.test,001,b@example.test'),
  ).toThrow()
  expect(() => parseStudentCsv('Name,Admission Number\nA,001')).toThrow()
  expect(() => parseStudentCsv('Name,Email,Admission Number\n"Unclosed,a@example.test,001')).toThrow()
})

it('keeps local Auth away from hosted or unapproved endpoints', () => {
  expect(localBackendAllowed(true, 'http://localhost:5173', 'http://127.0.0.1:54321')).toBe(true)
  expect(localBackendAllowed(false, 'http://localhost:5173', 'http://127.0.0.1:54321')).toBe(false)
  expect(localBackendAllowed(true, 'https://smart-resolve-web.vercel.app', 'http://127.0.0.1:54321')).toBe(
    false,
  )
  expect(localBackendAllowed(true, 'http://localhost:5173', 'https://example.supabase.co')).toBe(false)
})

it('quarantines recognizable signatures and rejects mismatched or oversized files', () => {
  const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d])
  expect(verificationFileStatus('application/pdf', 14, pdf)).toBe('quarantined')
  expect(verificationFileStatus('image/png', 14, pdf)).toBe('rejected')
  expect(verificationFileStatus('application/pdf', 5242881, pdf)).toBe('rejected')
})
