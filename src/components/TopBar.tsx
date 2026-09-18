import { useState } from 'react'
import { NavLink } from 'react-router-dom'

import { useTenant } from '../features/branding/hooks'

function InitialBadge({ name }: { name: string }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  return (
    <div
      data-testid="topbar-initial-badge"
      className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-bold text-white"
    >
      {initial}
    </div>
  )
}

function Logo({ url, name }: { url: string | null | undefined; name: string }) {
  const [error, setError] = useState(false)
  if (!url || error) {
    return <InitialBadge name={name} />
  }

  return (
    <img
      src={url}
      alt={`${name} logo`}
      data-testid="topbar-logo"
      className="h-8 w-8 rounded-full object-cover"
      onError={() => setError(true)}
    />
  )
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium transition ${
    isActive ? 'bg-primary text-white' : 'text-gray-700 hover:bg-gray-100'
  }`

export default function TopBar() {
  const { data: tenant, isLoading } = useTenant()

  const displayName = tenant?.settings?.display_name ?? tenant?.name ?? 'Store'
  const logoUrl = tenant?.settings?.logo_url

  return (
    <header className="border-b border-gray-200 bg-white shadow-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          {isLoading ? (
            <div className="h-8 w-8 animate-pulse rounded-full bg-gray-200" />
          ) : (
            <Logo url={logoUrl} name={displayName} />
          )}
          <span className="text-lg font-semibold text-gray-900" data-testid="topbar-business-name">
            {displayName}
          </span>
        </div>

        <nav className="flex items-center gap-1">
          <NavLink to="/pos" className={navLinkClass}>
            POS
          </NavLink>
          <NavLink to="/inventory" className={navLinkClass}>
            Inventory
          </NavLink>
          <NavLink to="/reports" className={navLinkClass}>
            Reports
          </NavLink>
          <NavLink to="/settings/branding" className={navLinkClass}>
            Branding
          </NavLink>
        </nav>
      </div>
    </header>
  )
}
