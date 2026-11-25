import { Eye, EyeOff, LoaderCircle, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { IconButton } from './ui'

export function AuthScreen({
  title,
  description,
  icon: Icon,
  children,
  wide = false,
}: {
  title: string
  description: string
  icon: LucideIcon
  children: ReactNode
  wide?: boolean
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [title])

  return (
    <section
      className={wide ? 'auth-screen auth-screen-wide' : 'auth-screen'}
      aria-labelledby="auth-screen-title"
    >
      <div className="auth-screen-heading">
        <span className="auth-screen-icon">
          <Icon size={23} aria-hidden="true" />
        </span>
        <h1 id="auth-screen-title" ref={heading} tabIndex={-1}>
          {title}
        </h1>
        <p>{description}</p>
      </div>
      {children}
    </section>
  )
}

export function AuthInput({
  label,
  icon: Icon,
  type = 'text',
  hint,
  ...props
}: ComponentProps<'input'> & {
  label: string
  icon: LucideIcon
  hint?: string
}) {
  const id = useId()
  const [show, setShow] = useState(false)
  const password = type === 'password'
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      <div className={'auth-field-control' + (password ? ' auth-field-password' : '')}>
        <Icon size={18} className="auth-input-icon" aria-hidden="true" />
        <input
          {...props}
          id={id}
          type={password && show ? 'text' : type}
          aria-describedby={hint ? id + '-hint' : undefined}
        />
        {password && (
          <IconButton
            aria-label={(show ? 'Hide ' : 'Show ') + label.toLowerCase()}
            aria-pressed={show}
            onClick={() => setShow(!show)}
          >
            {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </IconButton>
        )}
      </div>
      {hint && (
        <p className="auth-hint" id={id + '-hint'}>
          {hint}
        </p>
      )}
    </div>
  )
}

export function AuthFeedback({ error, message, busy }: { error: string; message: string; busy: boolean }) {
  return (
    <>
      {error && (
        <p className="auth-feedback auth-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="auth-feedback" role="status">
          {message}
        </p>
      )}
      {busy && (
        <p className="auth-progress" role="status">
          <LoaderCircle size={16} aria-hidden="true" /> Working…
        </p>
      )}
    </>
  )
}
