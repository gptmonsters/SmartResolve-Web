import * as Dialog from '@radix-ui/react-dialog'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Inbox, Search, ShieldCheck, X } from 'lucide-react'
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'

type ActionStyle = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
type ActionProps = { appearance?: ActionStyle; className?: string }

function actionClass(appearance: ActionStyle, className: string) {
  return ['button', appearance, className].filter(Boolean).join(' ')
}

export function Button({
  appearance = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & ActionProps) {
  return <button {...props} type={type} className={actionClass(appearance, className)} />
}

export function IconButton({
  className = '',
  type = 'button',
  ...props
}: ComponentProps<'button'> & { 'aria-label': string }) {
  return <button {...props} type={type} className={['icon', className].filter(Boolean).join(' ')} />
}

export function ActionLink({ appearance = 'secondary', className = '', ...props }: LinkProps & ActionProps) {
  return <Link {...props} className={actionClass(appearance, className)} />
}

export function InlineLink({ className = '', ...props }: LinkProps) {
  return <Link {...props} className={['inline-link', className].filter(Boolean).join(' ')} />
}

export function Logo() {
  return (
    <Link className="logo" to="/">
      <span className="logo-mark">
        <ShieldCheck size={22} />
      </span>
      <span>
        Smart<span className="accent">Resolve</span>
      </span>
    </Link>
  )
}
export function Badge({ children }: { children: string }) {
  const color =
    /closed|resolved|active|approved|operational/i.test(children) && !/inactive|deactivated/i.test(children)
      ? 'green'
      : /urgent|overdue|suspended|rejected/i.test(children)
        ? 'red'
        : /pending|awaiting|evidence|reopening|invited/i.test(children)
          ? 'amber'
          : 'blue'
  return <span className={'badge ' + color}>{children}</span>
}
export function Heading({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}
export function Panel({
  title,
  children,
  action,
}: {
  title?: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="panel">
      {(title || action) && (
        <div className="panel-heading">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
export function Empty({
  title = 'No records found',
  message = 'Try a different search or filter.',
}: {
  title?: string
  message?: string
}) {
  return (
    <div className="empty">
      <Inbox size={25} />
      <strong>{title}</strong>
      <p>{message}</p>
    </div>
  )
}
export function Modal({
  title,
  trigger,
  children,
}: {
  title: string
  trigger: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog"
          onSubmit={(event) => {
            if (!event.defaultPrevented) setOpen(false)
          }}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title} in SmartResolve</Dialog.Description>
          <Dialog.Close asChild>
            <IconButton className="dialog-close" aria-label="Close">
              <X size={20} />
            </IconButton>
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export const CloseModal = Dialog.Close
export type Column<T> = { label: string; value: (r: T) => string; render?: (r: T) => ReactNode }
export function Directory<T extends { id: string }>({
  rows,
  columns,
  filter,
  empty = 'No records found',
}: {
  rows: T[]
  columns: Column<T>[]
  filter?: (r: T) => string
  empty?: string
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState({ column: -1, ascending: true })
  const [page, setPage] = useState(0)
  const values = filter ? [...new Set(rows.map(filter))].filter(Boolean) : []
  const matching = rows.filter(
    (r) =>
      (!status || filter?.(r) === status) &&
      columns.some((c) => c.value(r).toLowerCase().includes(query.trim().toLowerCase())),
  )
  const order = columns[sort.column]
  if (order)
    matching.sort(
      (a, b) =>
        order.value(a).localeCompare(order.value(b), undefined, { numeric: true }) *
        (sort.ascending ? 1 : -1),
    )
  const size = 6
  const last = Math.max(0, Math.ceil(matching.length / size) - 1)
  const current = Math.min(page, last)
  return (
    <div className="directory">
      <div className="toolbar">
        <label className="search-field">
          <Search size={17} />
          <input
            aria-label="Search records"
            placeholder="Search records…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(0)
            }}
          />
        </label>
        {filter && (
          <select
            aria-label="Filter records"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(0)
            }}
          >
            <option value="">All statuses</option>
            {values.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        )}
      </div>
      {matching.length ? (
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th
                  key={c.label}
                  aria-sort={sort.column === i ? (sort.ascending ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    className="sort"
                    onClick={() => {
                      setSort({ column: i, ascending: sort.column !== i || !sort.ascending })
                      setPage(0)
                    }}
                  >
                    {c.label}
                    {sort.column === i && (sort.ascending ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matching.slice(current * size, (current + 1) * size).map((r) => (
              <tr key={r.id}>
                {columns.map((c) => (
                  <td key={c.label} data-label={c.label}>
                    {c.render ? c.render(r) : c.value(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title={empty} />
      )}
      <div className="pagination">
        <span>
          {matching.length ? current * size + 1 : 0}–{Math.min((current + 1) * size, matching.length)} of{' '}
          {matching.length}
        </span>
        <div>
          <button
            className="icon"
            aria-label="Previous page"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="icon"
            aria-label="Next page"
            disabled={current >= last}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}
export function FilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const source = URL.createObjectURL(file)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [file])
  return (
    url &&
    (file.type.startsWith('image/') ? (
      <a href={url} target="_blank" rel="noreferrer">
        <img className="file-preview" src={url} alt={file.name} />
      </a>
    ) : (
      <a className="inline-link" href={url} target="_blank" rel="noreferrer">
        Open PDF preview
      </a>
    ))
  )
}
export function Upload({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const [error, setError] = useState('')
  return (
    <div className="upload">
      <Field label="Select images or PDFs (up to 5 MB each)">
        <input
          type="file"
          accept="image/*,application/pdf"
          multiple
          onChange={(e) => {
            const selected = Array.from(e.target.files ?? [])
            const valid = selected.filter(
              (file) =>
                (file.type.startsWith('image/') || file.type === 'application/pdf') &&
                file.size <= 5 * 1024 * 1024,
            )
            setError(
              valid.length !== selected.length
                ? 'Some files could not be added. Choose an image or PDF under 5 MB.'
                : '',
            )
            onChange([
              ...files,
              ...valid.filter((file) => !files.some((existing) => existing.name === file.name)),
            ])
            e.target.value = ''
          }}
        />
      </Field>
      {error && <p role="alert">{error}</p>}
      {files.map((file) => (
        <div key={file.name} className="file-row">
          <span>{file.name}</span>
          <FilePreview file={file} />
          <button
            className="button quiet"
            type="button"
            onClick={() => onChange(files.filter((item) => item !== file))}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  )
}
