import { useQuery } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Location {
  id: string
  tenant_id: string
  name: string
}

const LOCATIONS_KEY = ['locations', DEMO_TENANT_ID]

export function useLocations() {
  return useQuery<Location[]>({
    queryKey: LOCATIONS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('locations')
        .select('id, name, tenant_id')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as Location[]
    },
  })
}
