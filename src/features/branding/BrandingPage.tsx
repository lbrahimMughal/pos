import { useEffect, useState } from 'react'

import { useTenant, useUpdateBranding } from './hooks'

export default function BrandingPage() {
  const { data: tenant, isLoading } = useTenant()
  const updateBranding = useUpdateBranding()

  const [displayName, setDisplayName] = useState('')
  const [primaryColor, setPrimaryColor] = useState('#2563eb')
  const [logoUrl, setLogoUrl] = useState('')

  useEffect(() => {
    if (tenant) {
      setDisplayName(tenant.settings.display_name ?? tenant.name ?? '')
      setPrimaryColor(tenant.settings.primary_color ?? '#2563eb')
      setLogoUrl(tenant.settings.logo_url ?? '')
    }
  }, [tenant])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    updateBranding.mutate({
      display_name: displayName,
      primary_color: primaryColor,
      logo_url: logoUrl || null,
    })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <p className="text-gray-600">Loading branding…</p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="mb-6 text-2xl font-semibold text-gray-900">Branding</h1>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div>
          <label htmlFor="display_name" className="block text-sm font-medium text-gray-700">
            Business name
          </label>
          <input
            id="display_name"
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            data-testid="branding-display-name"
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="primary_color" className="block text-sm font-medium text-gray-700">
            Primary color
          </label>
          <div className="mt-1 flex items-center gap-3">
            <input
              id="primary_color"
              type="color"
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              data-testid="branding-primary-color"
              className="h-10 w-16 cursor-pointer rounded border border-gray-300 p-1"
            />
            <input
              type="text"
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              className="w-32 rounded-md border border-gray-300 px-3 py-2 text-sm font-mono focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="logo_url" className="block text-sm font-medium text-gray-700">
            Logo URL
          </label>
          <input
            id="logo_url"
            type="url"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://example.com/logo.png"
            data-testid="branding-logo-url"
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
          <p className="mt-1 text-xs text-gray-500">Leave empty to show an initial-letter badge.</p>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={updateBranding.isPending}
            data-testid="branding-save"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50"
          >
            {updateBranding.isPending ? 'Saving…' : 'Save Branding'}
          </button>
          {updateBranding.isSuccess && (
            <span className="text-sm text-green-600" data-testid="branding-saved">
              Saved
            </span>
          )}
          {updateBranding.error && (
            <span className="text-sm text-red-600">{updateBranding.error.message}</span>
          )}
        </div>
      </form>
    </div>
  )
}
