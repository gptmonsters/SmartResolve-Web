import Papa from 'papaparse'

export type StudentInput = { name: string; email: string; admissionNumber: string; unitId: string }
export function parseStudentCsv(csv: string): StudentInput[] {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim().toLowerCase(),
  })
  if (parsed.errors.length) {
    const error = parsed.errors[0]
    throw new Error('CSV validation failed at data row ' + ((error.row ?? 0) + 1) + ': ' + error.message)
  }
  const fields = parsed.meta.fields ?? []
  if (
    Object.keys(
      (parsed.meta as typeof parsed.meta & { renamedHeaders?: Record<string, string> }).renamedHeaders ?? {},
    ).length ||
    !['name', 'email', 'admission number'].every((field) => fields.includes(field)) ||
    fields.some((field) => !['name', 'email', 'admission number', 'unit id'].includes(field))
  ) {
    throw new Error('CSV headers must be Name, Email, Admission Number, and optional Unit ID.')
  }
  if (parsed.data.length < 1 || parsed.data.length > 100)
    throw new Error('CSV must contain 1 to 100 data rows.')
  return parsed.data.map((row) => ({
    name: row.name.trim(),
    email: row.email.trim(),
    admissionNumber: row['admission number'].trim(),
    unitId: row['unit id']?.trim() ?? '',
  }))
}
