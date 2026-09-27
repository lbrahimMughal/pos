import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface StockTransferLineInput {
  item_id: string
  qty: number
}

export interface StockTransferItem {
  id: string
  stock_transfer_id: string
  item_id: string
  qty: number
  items: { name: string } | null
}

export interface StockTransfer {
  id: string
  tenant_id: string
  from_location_id: string
  to_location_id: string
  status: string
  notes: string | null
  created_at: string
  from: { name: string } | null
  to: { name: string } | null
  stock_transfer_items: { count: number }[]
}

export interface StockTransferDetail {
  id: string
  tenant_id: string
  from_location_id: string
  to_location_id: string
  status: string
  notes: string | null
  created_at: string
  from: { name: string } | null
  to: { name: string } | null
  stock_transfer_items: StockTransferItem[]
}

const TRANSFERS_KEY = ['stock-transfers', DEMO_TENANT_ID]

export function useStockTransfers() {
  return useQuery<StockTransfer[]>({
    queryKey: TRANSFERS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_transfers')
        .select('*, from:locations!from_location_id(name), to:locations!to_location_id(name), stock_transfer_items(count)')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as StockTransfer[]
    },
  })
}

export function useStockTransfer(id: string | null) {
  return useQuery<StockTransferDetail | null>({
    queryKey: ['stock-transfer', id],
    queryFn: async () => {
      if (!id) return null
      const { data, error } = await supabase
        .from('stock_transfers')
        .select('*, from:locations!from_location_id(name), to:locations!to_location_id(name), stock_transfer_items(*, items(name))')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return (data ?? null) as StockTransferDetail | null
    },
    enabled: !!id,
  })
}

export function useCreateStockTransfer() {
  const queryClient = useQueryClient()

  return useMutation<string, Error, { fromLocationId: string; toLocationId: string; lines: StockTransferLineInput[]; notes?: string | null }>({
    mutationFn: async ({ fromLocationId, toLocationId, lines, notes }) => {
      const { data, error } = await supabase.rpc('create_stock_transfer', {
        p_tenant_id: DEMO_TENANT_ID,
        p_from_location_id: fromLocationId,
        p_to_location_id: toLocationId,
        p_lines: lines as unknown as Record<string, unknown>[],
        p_notes: notes,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TRANSFERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useCompleteStockTransfer() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (transferId) => {
      const { error } = await supabase.rpc('complete_stock_transfer', { p_transfer_id: transferId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TRANSFERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['stock-transfer'] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useCancelStockTransfer() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (transferId) => {
      const { error } = await supabase.rpc('cancel_stock_transfer', { p_transfer_id: transferId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TRANSFERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['stock-transfer'] })
    },
  })
}
