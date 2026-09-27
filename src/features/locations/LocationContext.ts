import { createContext } from 'react'

import type { Location } from './hooks'

export interface LocationContextValue {
  cashierId: string | null | undefined
  setCashierId: (id: string | null) => void
  activeLocationId: string | null
  activeLocation: Location | null
  setActiveLocationId: (id: string) => void
  locations: Location[]
  isLoading: boolean
}

export const LocationContext = createContext<LocationContextValue | null>(null)
