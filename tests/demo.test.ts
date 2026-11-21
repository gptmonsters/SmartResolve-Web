import assert from 'node:assert/strict'
import test from 'node:test'
import { isOpen, people, roleCases, seed } from '../src/demo/data.ts'

test('demo complaint visibility is scoped to the selected role', () => {
  const { complaints } = seed()
  const otherInstitution = { ...complaints[0], id: 'SR-OTHER', institution: 'MRA' }
  assert.ok(!roleCases([...complaints, otherInstitution], 'institution-admin').includes(otherInstitution))
  assert.equal(roleCases(complaints, 'platform-admin').length, 0)
  assert.equal(roleCases(complaints, 'institution-admin').length, complaints.length)
  const student = roleCases(complaints, 'student')
  assert.ok(student.length && student.length < complaints.length)
  assert.ok(student.every((record) => record.student === people.student))
  const officer = roleCases(complaints, 'officer')
  assert.ok(officer.length && officer.length < complaints.length)
  assert.ok(officer.every((record) => record.officer === people.officer))
})

test('seeded complaints have unique references and valid categories and assignments', () => {
  const { complaints, records } = seed()
  assert.equal(new Set(complaints.map((record) => record.id)).size, complaints.length)
  assert.ok(
    complaints.every((record) => records.categories.some((category) => category.name === record.category)),
  )
  assert.ok(
    complaints.every(
      (record) => !record.officer || records.staff.some((officer) => officer.name === record.officer),
    ),
  )
  assert.ok(complaints.every((record) => isOpen(record) || record.resolution))
})
