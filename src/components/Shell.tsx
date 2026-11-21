import * as Dropdown from '@radix-ui/react-dropdown-menu'
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Menu,
  Monitor,
  PanelLeftClose,
  Search,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { people, roleCases, roleNames, demoRoles, type Role } from '../demo/data'
import { useDemo } from '../demo/store'
import { navigation, portalPath } from '../features/navigation'
import { CloseModal, Empty, Logo, Modal } from './ui'

type Theme = 'light' | 'dark' | 'system'
export function ThemeControl() {
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem('smartresolve-theme') as Theme) || 'system',
  )
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    localStorage.setItem('smartresolve-theme', theme)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [theme])
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="icon" aria-label="Theme">
        <Monitor size={19} />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" align="end">
          {(['light', 'dark', 'system'] as const).map((value) => (
            <Dropdown.Item className="dropdown-item" key={value} onSelect={() => setTheme(value)}>
              {value === 'system' ? 'System default' : value[0].toUpperCase() + value.slice(1)}
              {value === theme && ' ✓'}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  )
}
export function RoleMenu({ role }: { role: Role }) {
  const { setRole } = useDemo()
  const navigate = useNavigate()
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="role-trigger">
        Demo Mode <ChevronDown size={14} />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" align="end">
          <Dropdown.Label className="dropdown-label">Switch demo role</Dropdown.Label>
          {demoRoles.map((value) => (
            <Dropdown.Item
              className="dropdown-item"
              key={value}
              onSelect={() => {
                setRole(value)
                navigate(portalPath(value))
              }}
            >
              {roleNames[value]}
              {role === value && ' ✓'}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  )
}
export function Shell({ role, title, children }: { role: Role; title: string; children: ReactNode }) {
  const { data, setRole, reset, flash, notify } = useDemo()
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [query, setQuery] = useState('')
  const drawerOpenButton = useRef<HTMLButtonElement>(null)
  const drawerCloseButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!drawer) return
    drawerCloseButton.current?.focus()
    const media = matchMedia('(max-width: 820px)')
    const close = () => setDrawer(false)
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    media.addEventListener('change', close)
    return () => {
      document.removeEventListener('keydown', onKey)
      media.removeEventListener('change', close)
      drawerOpenButton.current?.focus()
    }
  }, [drawer])
  const navigate = useNavigate()
  const items = navigation[role]
  const cases = roleCases(data.complaints, role)
  const pages = [
    ...items.map((item) => ({ title: item.title, path: portalPath(role, item.id) })),
    ...cases.map((c) => ({ title: c.id + ' · ' + c.title, path: portalPath(role, 'complaints/' + c.id) })),
  ]
    .filter((item) => item.title.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 10)
  const displayName = data.settings[role + '/profile/Personal details/Display name'] || people[role]
  const institutionName =
    data.settings['institution-admin/settings/Institution profile and branding/Institution name'] ||
    'Northbridge University'
  return (
    <div className={'app-shell' + (collapsed ? ' collapsed' : '') + (drawer ? ' drawer-open' : '')}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {drawer && (
        <button className="drawer-shade" aria-label="Close navigation" onClick={() => setDrawer(false)} />
      )}
      <aside className="sidebar">
        <div className="sidebar-top">
          <Logo />
          <button
            className="icon collapse-button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeftClose size={18} />
          </button>
          <button
            className="icon drawer-close"
            ref={drawerCloseButton}
            aria-label="Close navigation"
            onClick={() => setDrawer(false)}
          >
            <X size={19} />
          </button>
        </div>
        <div className="institution">
          <span className="institution-icon">
            <Building2 size={19} />
          </span>
          <span>
            <strong>{role === 'platform-admin' ? 'SmartResolve Platform' : institutionName}</strong>
            <small>{roleNames[role]} workspace</small>
          </span>
        </div>
        <nav aria-label="Workspace" className="side-links">
          {items.map(({ id, icon: Icon, title }) => (
            <NavLink
              end={!id}
              title={title}
              key={id}
              to={portalPath(role, id)}
              onClick={() => {
                setDrawer(false)
                notify('')
              }}
            >
              <Icon size={18} />
              <span>{title}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link to="/help">
            <ShieldSymbol /> Help center
          </Link>
          <small>SmartResolve Demo Workspace</small>
        </div>
      </aside>
      <div className="workspace" inert={drawer}>
        <header className="topbar">
          <div className="top-left">
            <button
              className="icon mobile-menu"
              ref={drawerOpenButton}
              aria-expanded={drawer}
              aria-label="Open navigation"
              onClick={() => setDrawer(true)}
            >
              <Menu size={23} />
            </button>
            <div className="crumb">
              <Link to={portalPath(role)}>Workspace</Link>
              <ChevronRight size={14} />
              <span>{title}</span>
            </div>
          </div>
          <div className="top-actions">
            <Modal
              title="Search workspace"
              trigger={
                <button className="top-search" aria-label="Search workspace">
                  <Search size={18} />
                  <span>Search workspace</span>
                </button>
              }
            >
              <input
                className="full"
                aria-label="Search workspace pages and complaints"
                placeholder="Search pages and complaints…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="search-results">
                {pages.length ? (
                  pages.map((page) => (
                    <CloseModal key={page.path} asChild>
                      <Link to={page.path} onClick={() => setQuery('')}>
                        {page.title}
                      </Link>
                    </CloseModal>
                  ))
                ) : (
                  <Empty />
                )}
              </div>
            </Modal>
            <Modal
              title="Recent notifications"
              trigger={
                <button className="icon" aria-label="Recent notifications">
                  <Bell size={19} />
                </button>
              }
            >
              <div className="stack">
                {cases.slice(0, 3).map((c) => (
                  <p key={c.id}>
                    <strong>{c.id}</strong> · {c.status} · {c.title}
                  </p>
                ))}
                {!cases.length && <p>Demo workspace is up to date.</p>}
              </div>
            </Modal>
            <ThemeControl />
            <RoleMenu role={role} />
            <Dropdown.Root>
              <Dropdown.Trigger className="avatar" aria-label="User menu">
                {displayName
                  .split(' ')
                  .map((word) => word[0])
                  .join('')}
              </Dropdown.Trigger>
              <Dropdown.Portal>
                <Dropdown.Content className="dropdown" align="end">
                  <Dropdown.Label className="dropdown-label">{displayName}</Dropdown.Label>
                  <Dropdown.Item
                    className="dropdown-item"
                    onSelect={() =>
                      navigate(portalPath(role, role === 'platform-admin' ? 'settings' : 'profile'))
                    }
                  >
                    Profile and settings
                  </Dropdown.Item>
                  <Dropdown.Item
                    className="dropdown-item"
                    onSelect={() => {
                      if (window.confirm('Restore the fictional sample records?')) reset()
                    }}
                  >
                    Reset demo data
                  </Dropdown.Item>
                  <Dropdown.Item
                    className="dropdown-item"
                    onSelect={() => {
                      setRole(null)
                      navigate('/login')
                    }}
                  >
                    Exit demo
                  </Dropdown.Item>
                </Dropdown.Content>
              </Dropdown.Portal>
            </Dropdown.Root>
          </div>
        </header>
        <main id="main" className="main-content" tabIndex={-1}>
          {flash && (
            <div className="toast" role="status">
              <span>{flash}</span>
              <button className="icon" aria-label="Dismiss message" onClick={() => notify('')}>
                <X size={16} />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
      <nav className="bottom-nav" inert={drawer} aria-label="Quick navigation">
        {items.slice(0, 4).map(({ id, icon: Icon, title }) => (
          <NavLink end={!id} key={id} to={portalPath(role, id)}>
            <Icon size={19} />
            <span>{title}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
function ShieldSymbol() {
  return <span aria-hidden="true">ⓘ</span>
}
