import { useMemo, useState, type ReactNode } from 'react'

import { LocationContext } from './LocationContext'
import { useLocations } from './hooks'

export default function LocationProvider({ children }: { children: ReactNode }) {
  const { data: locations, isLoading } = useLocations()

  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null)

  const [cashiers, setCashiers] = useState<Record<string, string | null>>({})

  const value = useMemo(() => {
    const list = locations ?? []
    const activeLocationId = selectedLocationId ?? list[0]?.id ?? null
    const activeLocation = list.find((l) => l.id === activeLocationId) ?? null
    return {
      cashierId: activeLocationId ? cashiers[activeLocationId] : undefined,
      setCashierId: (id: string | null) => { if (activeLocationId) setCashiers(previous => ({ ...previous, [activeLocationId]: id })) },
      activeLocationId,
      activeLocation,
      setActiveLocationId: setSelectedLocationId,
      locations: list,
      isLoading,
    }
  }, [locations, selectedLocationId, isLoading, cashiers])

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}
