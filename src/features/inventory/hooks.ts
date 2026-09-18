import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Category {
  id: string
  name: string
}

export interface InventoryItem {
  id: string
  name: string
  price: number
  category_id: string | null
  categories: { name: string } | null
  track_stock: boolean
  is_active: boolean
  stock: number
}

export interface ItemFormValues {
  name: string
  price: number
  category_id: string
  track_stock: boolean
  is_active: boolean
}

export interface StockAdjustmentValues {
  item_id: string
  delta_qty: number
  reason_type: 'adjustment'
}

const ITEMS_QUERY_KEY = ['items', DEMO_TENANT_ID]

export function useInventoryItems() {
  return useQuery<InventoryItem[]>({
    queryKey: ITEMS_QUERY_KEY,
    queryFn: async () => {
      const [{ data: items, error: itemsError }, { data: ledger, error: ledgerError }] = await Promise.all([
        supabase
          .from('items')
          .select('*, categories(name)')
          .eq('tenant_id', DEMO_TENANT_ID)
          .order('name'),
        supabase
          .from('stock_ledger')
          .select('item_id, delta_qty')
          .eq('tenant_id', DEMO_TENANT_ID),
      ])

      if (itemsError) throw itemsError
      if (ledgerError) throw ledgerError

      const stockByItem = new Map<string, number>()
      ledger?.forEach((row) => {
        stockByItem.set(row.item_id, (stockByItem.get(row.item_id) ?? 0) + Number(row.delta_qty))
      })

      return (items ?? []).map((item) => ({
        ...item,
        stock: stockByItem.get(item.id) ?? 0,
      })) as InventoryItem[]
    },
    staleTime: 30_000,
  })
}

export function useCategories() {
  return useQuery<Category[]>({
    queryKey: ['categories', DEMO_TENANT_ID],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('name')

      if (error) throw error
      return (data ?? []) as Category[]
    },
  })
}

export function useCreateItem() {
  const queryClient = useQueryClient()

  return useMutation<InventoryItem, Error, ItemFormValues>({
    mutationFn: async (values) => {
      const { data, error } = await supabase
        .from('items')
        .insert({
          tenant_id: DEMO_TENANT_ID,
          name: values.name,
          price: values.price,
          category_id: values.category_id || null,
          track_stock: values.track_stock,
          is_active: true,
        })
        .select('*, categories(name)')
        .single()

      if (error) throw error
      return { ...data, stock: 0 } as InventoryItem
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEY })
    },
  })
}

export function useUpdateItem() {
  const queryClient = useQueryClient()

  return useMutation<InventoryItem, Error, { id: string } & ItemFormValues>({
    mutationFn: async ({ id, ...values }) => {
      const { data, error } = await supabase
        .from('items')
        .update({
          name: values.name,
          price: values.price,
          category_id: values.category_id || null,
          track_stock: values.track_stock,
          is_active: values.is_active,
        })
        .eq('id', id)
        .eq('tenant_id', DEMO_TENANT_ID)
        .select('*, categories(name)')
        .single()

      if (error) throw error
      return data as InventoryItem
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEY })
    },
  })
}

export function useAdjustStock() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, StockAdjustmentValues>({
    mutationFn: async ({ item_id, delta_qty }) => {
      const { data: locationRows, error: locationError } = await supabase
        .from('locations')
        .select('id')
        .eq('tenant_id', DEMO_TENANT_ID)
        .limit(1)

      if (locationError) throw locationError
      const location_id = locationRows?.[0]?.id
      if (!location_id) throw new Error('No location found for demo tenant')

      const { error } = await supabase.from('stock_ledger').insert({
        tenant_id: DEMO_TENANT_ID,
        location_id,
        item_id,
        delta_qty,
        reason_type: 'adjustment',
      })

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEY })
    },
  })
}
