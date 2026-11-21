import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { date, isDemoRole, seed, type Complaint, type DemoData, type RecordItem, type DemoRole } from './data'

const key = 'smartresolve-demo-v1'
function initial(): DemoData {
  try {
    const saved = localStorage.getItem(key)
    const parsed = saved ? JSON.parse(saved) : null
    return parsed &&
      Array.isArray(parsed.complaints) &&
      parsed.records &&
      parsed.settings &&
      Array.isArray(parsed.read)
      ? parsed
      : seed()
  } catch {
    return seed()
  }
}
type Demo = {
  data: DemoData
  role: DemoRole | null
  setRole: (role: DemoRole | null) => void
  change: (update: (previous: DemoData) => DemoData) => void
  updateComplaint: (
    id: string,
    patch: Partial<Complaint>,
    text: string,
    kind?: 'activity' | 'message' | 'note',
  ) => void
  saveRecord: (key: string, record: RecordItem) => void
  files: Record<string, File>
  rememberFiles: (values: File[], scope: string) => void
  flash: string
  notify: (message: string) => void
  reset: () => void
}
const Context = createContext<Demo | null>(null)
export function Provider({ children }: { children: ReactNode }) {
  const [data, setData] = useState(initial)
  const [role, setDemoRole] = useState<DemoRole | null>(() => {
    const stored = sessionStorage.getItem('smartresolve-role')
    return isDemoRole(stored) ? stored : null
  })
  const [files, setFiles] = useState<Record<string, File>>({})
  const [flash, notify] = useState('')
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data))
    } catch {
      notify('Browser storage is unavailable. Demo changes will last for this session.')
    }
  }, [data])
  const change: Demo['change'] = setData
  const setRole: Demo['setRole'] = (value) => {
    const next = isDemoRole(value) ? value : null
    if (next) sessionStorage.setItem('smartresolve-role', next)
    else sessionStorage.removeItem('smartresolve-role')
    setDemoRole(next)
  }
  const updateComplaint: Demo['updateComplaint'] = (id, patch, text, kind = 'activity') => {
    change((previous) => ({
      ...previous,
      complaints: previous.complaints.map((c) =>
        c.id === id
          ? { ...c, ...patch, updated: date(), entries: [...c.entries, { at: date(), text, kind }] }
          : c,
      ),
    }))
    notify('Demo complaint updated.')
  }
  const saveRecord: Demo['saveRecord'] = (key, record) => {
    change((previous) => ({
      ...previous,
      records: {
        ...previous.records,
        [key]: [record, ...(previous.records[key] ?? []).filter((item) => item.id !== record.id)],
      },
    }))
    notify('Demo record saved.')
  }
  const rememberFiles: Demo['rememberFiles'] = (values, scope) =>
    setFiles((previous) => ({
      ...previous,
      ...Object.fromEntries(values.map((file) => [scope + '/' + file.name, file])),
    }))
  const reset = () => {
    change(seed)
    setFiles({})
    notify('Demo data restored.')
  }
  return (
    <Context.Provider
      value={{
        data,
        role,
        setRole,
        change,
        updateComplaint,
        saveRecord,
        files,
        rememberFiles,
        flash,
        notify,
        reset,
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function useDemo() {
  const value = useContext(Context)
  if (!value) throw new Error('Demo provider is missing')
  return value
}
