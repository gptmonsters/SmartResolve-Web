import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complaintFileStatus } from '../functions/_shared/complaint-file.mjs'

test('four supported signatures may enter quarantine only', () => {
  for (const [filename, type, header] of [
    ['private.PDF', 'application/pdf', Buffer.from('%PDF-')],
    ['private.jpg', 'image/jpeg', Uint8Array.of(255, 216, 255)],
    ['private.png', 'image/png', Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)],
    ['private.webp', 'image/webp', Buffer.from('RIFF0000WEBP')],
  ]) {
    assert.equal(complaintFileStatus(filename, type, 1024, header), 'quarantined')
    assert.equal(complaintFileStatus(filename, type, 5 * 1024 * 1024 + 1, header), 'rejected')
    assert.equal(complaintFileStatus(filename + '.exe', type, 1024, header), 'rejected')
    assert.equal(complaintFileStatus(filename, type, 1024, Buffer.from('invalid')), 'rejected')
  }
})
