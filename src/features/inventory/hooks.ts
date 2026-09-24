import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useActiveLocation } from '../locations/useActiveLocation'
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
  barcode: string | null
  category_id: string | null
  categories: { name: string } | null
  track_stock: boolean
  is_active: boolean
  stock: number
  totalStock: number
}

export interface ItemFormValues {
  name: string
  price: number
  category_id: string
  barcode: string
  track_stock: boolean
  is_active: boolean
}

export interface StockAdjustmentValues {
  item_id: string
  variant_id?: string
  delta_qty: number
  reason_type: 'adjustment'
}

export interface ItemVariant {
  id: string
  tenant_id: string
  item_id: string
  sku: string | null
  barcode: string | null
  variant_attributes: Record<string, string>
  price_delta: number
  is_active: boolean
  created_at: string
  stock: number
  totalStock: number
}

const ITEMS_QUERY_KEY = ['items', DEMO_TENANT_ID]

export function useInventoryItems() {
  const { activeLocationId } = useActiveLocation()

  return useQuery<InventoryItem[]>({
    queryKey: ['items', DEMO_TENANT_ID, activeLocationId],
    queryFn: async () => {
      if (!activeLocationId) throw new Error('No active location selected')

      const [{ data: items, error: itemsError }, { data: stockRows, error: stockError }] = await Promise.all([
        supabase
          .from('items')
          .select('*, categories(name)')
          .eq('tenant_id', DEMO_TENANT_ID)
          .order('name'),
        supabase
          .from('item_stock_levels')
          .select('item_id, location_id, variant_id, qty')
          .eq('tenant_id', DEMO_TENANT_ID),
      ])

      if (itemsError) throw itemsError
      if (stockError) throw stockError

      const activeStock = new Map<string, number>()
      const totalStock = new Map<string, number>()
      stockRows?.forEach((row) => {
        const qty = Number(row.qty)
        // Base-item stock is tracked with variant_id null. Once an item has
        // variants, variant-level stock is shown instead; the base row stays
        // separate and does not aggregate the variants.
        if (row.location_id === activeLocationId && row.variant_id === null) {
          activeStock.set(row.item_id, qty)
        }
        totalStock.set(row.item_id, (totalStock.get(row.item_id) ?? 0) + qty)
      })

      return (items ?? []).map((item) => ({
        ...item,
        stock: activeStock.get(item.id) ?? 0,
        totalStock: totalStock.get(item.id) ?? 0,
      })) as InventoryItem[]
    },
    enabled: !!activeLocationId,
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
          barcode: values.barcode || null,
          track_stock: values.track_stock,
          is_active: true,
        })
        .select('*, categories(name)')
        .single()

      if (error) throw error
      return { ...data, stock: 0, totalStock: 0 } as InventoryItem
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
          barcode: values.barcode || null,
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

export function useItemVariants(itemId: string | null) {
  const { activeLocationId } = useActiveLocation()

  return useQuery<ItemVariant[]>({
    queryKey: ['item-variants', itemId, activeLocationId],
    queryFn: async () => {
      if (!itemId || !activeLocationId) return []

      const [{ data: variants, error: variantsError }, { data: stockRows, error: stockError }] = await Promise.all([
        supabase
          .from('item_variants')
          .select('*')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('item_id', itemId)
          .eq('is_active', true)
          .order('created_at', { ascending: true }),
        supabase
          .from('item_stock_levels')
          .select('variant_id, qty')
          .eq('tenant_id', DEMO_TENANT_ID)
          .eq('item_id', itemId)
          .eq('location_id', activeLocationId),
      ])

      if (variantsError) throw variantsError
      if (stockError) throw stockError

      const stockByVariant = new Map<string, number>()
      stockRows?.forEach((row) => {
        if (row.variant_id !== null) {
          stockByVariant.set(row.variant_id, Number(row.qty))
        }
      })

      return (variants ?? []).map((v) => ({
        ...v,
        variant_attributes: (v.variant_attributes ?? {}) as Record<string, string>,
        stock: stockByVariant.get(v.id) ?? 0,
        totalStock: stockByVariant.get(v.id) ?? 0,
      })) as ItemVariant[]
    },
    enabled: !!itemId && !!activeLocationId,
    staleTime: 30_000,
  })
}

export function useCreateVariant() {
  const queryClient = useQueryClient()

  return useMutation<ItemVariant, Error, { itemId: string } & Omit<ItemVariant, 'id' | 'tenant_id' | 'item_id' | 'created_at' | 'is_active' | 'stock' | 'totalStock'>>({
    mutationFn: async ({ itemId, ...values }) => {
      const { data, error } = await supabase
        .from('item_variants')
        .insert({
          tenant_id: DEMO_TENANT_ID,
          item_id: itemId,
          variant_attributes: values.variant_attributes,
          sku: values.sku || null,
          barcode: values.barcode || null,
          price_delta: values.price_delta,
        })
        .select()
        .single()

      if (error) throw error
      return { ...data, stock: 0, totalStock: 0 } as ItemVariant
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['item-variants', variables.itemId] })
      queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEY })
    },
  })
}

export function useAdjustStock() {
  const queryClient = useQueryClient()
  const { activeLocationId } = useActiveLocation()

  return useMutation<void, Error, StockAdjustmentValues>({
    mutationFn: async ({ item_id, variant_id, delta_qty }) => {
      const location_id = activeLocationId
      if (!location_id) throw new Error('No active location selected')

      const { error } = await supabase.from('stock_ledger').insert({
        tenant_id: DEMO_TENANT_ID,
        location_id,
        item_id,
        variant_id: variant_id || null,
        delta_qty,
        reason_type: 'adjustment',
      })

      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: ['item-variants'] })
    },
  })
}
