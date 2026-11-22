const limit = 5 * 1024 * 1024
const formats = {
  'application/pdf': (bytes) => starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]),
  'image/jpeg': (bytes) => starts(bytes, [0xff, 0xd8, 0xff]),
  'image/png': (bytes) => starts(bytes, [137, 80, 78, 71, 13, 10, 26, 10]),
  'image/webp': (bytes) => starts(bytes, [82, 73, 70, 70]) && starts(bytes.subarray(8), [87, 69, 66, 80]),
}
function starts(bytes, signature) {
  return signature.every((value, index) => bytes[index] === value)
}
export function verificationFileStatus(type, size, header) {
  if (!Number.isInteger(size) || size < 1 || size > limit || header.length > size) return 'rejected'
  if (!Object.hasOwn(formats, type) || !formats[type](header)) return 'rejected'
  return 'quarantined'
}
