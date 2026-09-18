import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface TenantSettings {
  display_name?: string
  primary_color?: string
  logo_url?: string | null
}

export interface Tenant {
  id: string
  name: string
  settings: TenantSettings
}

const TENANT_QUERY_KEY = ['tenant', DEMO_TENANT_ID]

export function useTenant() {
  return useQuery<Tenant>({
    queryKey: TENANT_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tenants')
        .select('id, name, settings')
        .eq('id', DEMO_TENANT_ID)
        .single()

      if (error) throw error
      return data as Tenant
    },
  })
}

export function useUpdateBranding() {
  const queryClient = useQueryClient()

  return useMutation<Tenant, Error, TenantSettings>({
    mutationFn: async (newSettings) => {
      const { data: current, error: fetchError } = await supabase
        .from('tenants')
        .select('settings')
        .eq('id', DEMO_TENANT_ID)
        .single()

      if (fetchError) throw fetchError

      const merged = { ...(current?.settings ?? {}), ...newSettings }

      const { data, error } = await supabase
        .from('tenants')
        .update({ settings: merged })
        .eq('id', DEMO_TENANT_ID)
        .select('id, name, settings')
        .single()

      if (error) throw error
      return data as Tenant
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TENANT_QUERY_KEY })
    },
  })
}
