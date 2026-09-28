import ShiftWidget from '../features/staff/ShiftWidget'
import { useAuth } from '../features/auth/AuthContext'
import { roadmapPages } from '../routes/roadmap'
import { useState } from 'react'
import { NavLink } from 'react-router-dom'

import { useTenant } from '../features/branding/hooks'
import SellGiftCardModal from '../features/gift-cards/SellGiftCardModal'
import { useActiveLocation } from '../features/locations/useActiveLocation'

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
  const { signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  async function logout() {
    setSigningOut(true)
    setSignOutError(null)
    try { await signOut() }
    catch (error) { setSignOutError(error instanceof Error ? error.message : 'Sign out failed') }
    finally { setSigningOut(false) }
  }
  const { data: tenant, isLoading } = useTenant()
  const { activeLocationId, setActiveLocationId, locations, isLoading: locationsLoading } = useActiveLocation()
  const [showSellGiftCard, setShowSellGiftCard] = useState(false)

  const displayName = tenant?.settings?.display_name ?? tenant?.name ?? 'Store'
  const logoUrl = tenant?.settings?.logo_url

  return (
    <header className="border-b border-gray-200 bg-white shadow-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap gap-3 items-center justify-between px-4 py-3">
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

        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Location
            <select
              data-testid="location-switcher"
              value={activeLocationId ?? ''}
              disabled={locationsLoading || locations.length === 0}
              onChange={(e) => setActiveLocationId(e.target.value)}
              className="rounded-md border border-gray-300 px-2 py-1 text-sm"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>{loc.name}</option>
              ))}
            </select>
          </label>

          {activeLocationId && <ShiftWidget key={activeLocationId} locationId={activeLocationId} />}

          <nav className="flex flex-wrap items-center gap-1">
          <NavLink to="/pos" className={navLinkClass}>
            POS
          </NavLink>
          <NavLink to="/staff" className={navLinkClass}>Staff</NavLink>
          <NavLink to="/customers" className={navLinkClass}>Customers</NavLink>
          <NavLink to="/inventory" className={navLinkClass}>
            Inventory
          </NavLink>
          <NavLink to="/purchasing" className={navLinkClass}>
            Purchasing
          </NavLink>
          <NavLink to="/refunds" className={navLinkClass}>
            Refunds
          </NavLink>
          <NavLink to="/transfers" className={navLinkClass}>
            Transfers
          </NavLink>
          <NavLink to="/stock-takes" className={navLinkClass}>
            Stock Takes
          </NavLink>
          <NavLink to="/reports" className={navLinkClass}>
            Reports
          </NavLink>
          <NavLink to="/settings/branding" className={navLinkClass}>
            Branding
          </NavLink>
          <details className="relative" onKeyDown={event => {
            if (event.key === 'Escape') {
              event.currentTarget.open = false
              event.currentTarget.querySelector('summary')?.focus()
            }
          }}>
            <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100">Coming Soon</summary>
            <div className="absolute left-0 z-50 mt-2 w-56 rounded-lg border border-gray-200 bg-white p-2 shadow-sm sm:left-auto sm:right-0">
              {roadmapPages.map(page => (
                <NavLink key={page.path} to={page.path} className={({ isActive }) => navLinkClass({ isActive }) + ' flex items-center justify-between gap-2'} onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>
                  {page.label}<span className="text-xs">Coming Soon</span>
                </NavLink>
              ))}
            </div>
          </details>
          <button
            type="button"
            data-testid="sell-gift-card-button"
            onClick={() => setShowSellGiftCard(true)}
            className="rounded-md px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-100"
          >
            Sell Gift Card
          </button>
        </nav>
          <button type="button" onClick={logout} disabled={signingOut} className="rounded-md border border-gray-300 px-3 py-2 text-sm disabled:opacity-50">{signingOut ? 'Signing out…' : 'Sign out'}</button>
          {signOutError && <p role="alert" className="text-sm text-red-600">{signOutError}</p>}
        </div>
      </div>
      {showSellGiftCard && <SellGiftCardModal onClose={() => setShowSellGiftCard(false)} />}
    </header>
  )
}
