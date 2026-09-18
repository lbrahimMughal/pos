import { useEffect } from 'react'

import { useTenant } from './hooks'

interface ThemeProviderProps {
  children: React.ReactNode
}

export default function ThemeProvider({ children }: ThemeProviderProps) {
  const { data: tenant } = useTenant()

  useEffect(() => {
    const color = tenant?.settings?.primary_color
    if (color) {
      document.documentElement.style.setProperty('--color-primary', color)
    }
  }, [tenant?.settings?.primary_color])

  return <>{children}</>
}
