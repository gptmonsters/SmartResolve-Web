import { verificationFileStatus } from './verification-file.mjs'

const mediaByExtension = new Map([
  ['pdf', 'application/pdf'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['webp', 'image/webp'],
])

// A valid header only permits quarantine. A scanner must independently approve the complete object.
export function complaintFileStatus(filename, mime, size, header) {
  const extension = /\.([a-z0-9]+)$/i.exec(filename)?.[1].toLowerCase()
  if (!extension || mediaByExtension.get(extension) !== mime) return 'rejected'
  return verificationFileStatus(mime, size, header)
}
