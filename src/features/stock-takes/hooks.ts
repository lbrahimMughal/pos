import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface StockTakeLine {
  id: string
  stock_take_id: string
  item_id: string
  variant_id: string | null
  system_qty: number
  counted_qty: number | null
  notes: string | null
  items: { name: string } | null
  item_variants: { variant_attributes: Record<string, string> } | null
}

export interface StockTake {
  id: string
  tenant_id: string
  location_id: string
  status: string
  notes: string | null
  created_at: string
  locations: { name: string } | null
  stock_take_lines: { count: number }[]
}

export interface StockTakeDetail {
  id: string
  tenant_id: string
  location_id: string
  status: string
  notes: string | null
  created_at: string
  locations: { name: string } | null
  stock_take_lines: StockTakeLine[]
}

export interface StockTakeLineInput {
  item_id: string
  variant_id?: string | null
}

export interface StockTakeCountInput {
  stock_take_line_id: string
  counted_qty: number
}

const STOCK_TAKES_KEY = ['stock-takes', DEMO_TENANT_ID]

export function useStockTakes() {
  return useQuery<StockTake[]>({
    queryKey: STOCK_TAKES_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_takes')
        .select('*, locations(name), stock_take_lines(count)')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as StockTake[]
    },
  })
}

export function useStockTake(id: string | null) {
  return useQuery<StockTakeDetail | null>({
    queryKey: ['stock-take', id],
    queryFn: async () => {
      if (!id) return null
      const { data, error } = await supabase
        .from('stock_takes')
        .select('*, locations(name), stock_take_lines(*, items(name), item_variants(variant_attributes))')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return (data ?? null) as StockTakeDetail | null
    },
    enabled: !!id,
  })
}

export function useCreateStockTake() {
  const queryClient = useQueryClient()

  return useMutation<string, Error, { locationId: string; items: StockTakeLineInput[]; notes?: string | null }>({
    mutationFn: async ({ locationId, items, notes }) => {
      const { data, error } = await supabase.rpc('create_stock_take', {
        p_tenant_id: DEMO_TENANT_ID,
        p_location_id: locationId,
        p_items: items as unknown as Record<string, unknown>[],
        p_notes: notes,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STOCK_TAKES_KEY })
    },
  })
}

export function useSubmitCount() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, { takeId: string; counts: StockTakeCountInput[] }>({
    mutationFn: async ({ takeId, counts }) => {
      const { error } = await supabase.rpc('submit_stock_take_count', {
        p_stock_take_id: takeId,
        p_counts: counts as unknown as Record<string, unknown>[],
      })
      if (error) throw error
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: STOCK_TAKES_KEY })
      queryClient.invalidateQueries({ queryKey: ['stock-take', variables.takeId] })
    },
  })
}

export function useFinalizeStockTake() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (takeId) => {
      const { error } = await supabase.rpc('finalize_stock_take', { p_stock_take_id: takeId })
      if (error) throw error
    },
    onSuccess: (_, takeId) => {
      queryClient.invalidateQueries({ queryKey: STOCK_TAKES_KEY })
      queryClient.invalidateQueries({ queryKey: ['stock-take', takeId] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useCancelStockTake() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (takeId) => {
      const { error } = await supabase.rpc('cancel_stock_take', { p_stock_take_id: takeId })
      if (error) throw error
    },
    onSuccess: (_, takeId) => {
      queryClient.invalidateQueries({ queryKey: STOCK_TAKES_KEY })
      queryClient.invalidateQueries({ queryKey: ['stock-take', takeId] })
    },
  })
}
