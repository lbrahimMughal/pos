import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface Supplier {
  id: string
  tenant_id: string
  name: string
  contact_name: string | null
  phone: string | null
  email: string | null
  notes: string | null
  created_at: string
}

export interface PurchaseOrderLineInput {
  item_id: string
  qty_ordered: number
  unit_cost: number
}

export interface PurchaseOrderItem {
  id: string
  purchase_order_id: string
  item_id: string
  qty_ordered: number
  qty_received: number
  unit_cost: number
  items: { name: string } | null
}

export interface PurchaseOrderListItem {
  id: string
  tenant_id: string
  location_id: string
  supplier_id: string
  status: string
  notes: string | null
  created_at: string
  suppliers: { name: string } | null
  purchase_order_items: { count: number }[]
}

export interface PurchaseOrderDetail {
  id: string
  tenant_id: string
  location_id: string
  supplier_id: string
  status: string
  notes: string | null
  created_at: string
  suppliers: { name: string } | null
  locations: { name: string } | null
  purchase_order_items: PurchaseOrderItem[]
}

const PURCHASE_ORDERS_KEY = ['purchase-orders', DEMO_TENANT_ID]
const SUPPLIERS_KEY = ['suppliers', DEMO_TENANT_ID]

export function useSuppliers() {
  return useQuery<Supplier[]>({
    queryKey: SUPPLIERS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('suppliers')
        .select('*')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('name')
      if (error) throw error
      return (data ?? []) as Supplier[]
    },
  })
}

export function useCreateSupplier() {
  const queryClient = useQueryClient()

  return useMutation<Supplier, Error, Omit<Supplier, 'id' | 'tenant_id' | 'created_at'>>({
    mutationFn: async (input) => {
      const { data, error } = await supabase
        .from('suppliers')
        .insert({ ...input, tenant_id: DEMO_TENANT_ID })
        .select()
        .single()
      if (error) throw error
      return data as Supplier
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SUPPLIERS_KEY })
    },
  })
}

export function usePurchaseOrders() {
  return useQuery<PurchaseOrderListItem[]>({
    queryKey: PURCHASE_ORDERS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('purchase_orders')
        .select('*, suppliers(name), purchase_order_items(count)')
        .eq('tenant_id', DEMO_TENANT_ID)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as PurchaseOrderListItem[]
    },
  })
}

export function usePurchaseOrder(id: string | null) {
  return useQuery<PurchaseOrderDetail | null>({
    queryKey: ['purchase-order', id],
    queryFn: async () => {
      if (!id) return null
      const { data, error } = await supabase
        .from('purchase_orders')
        .select('*, suppliers(name), locations(name), purchase_order_items(*, items(name))')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return (data ?? null) as PurchaseOrderDetail | null
    },
    enabled: !!id,
  })
}

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient()

  return useMutation<string, Error, { locationId: string; supplierId: string; lines: PurchaseOrderLineInput[]; notes?: string | null }>({
    mutationFn: async ({ locationId, supplierId, lines, notes }) => {
      const { data, error } = await supabase.rpc('create_purchase_order', {
        p_tenant_id: DEMO_TENANT_ID,
        p_location_id: locationId,
        p_supplier_id: supplierId,
        p_lines: lines as unknown as Record<string, unknown>[],
        p_notes: notes,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PURCHASE_ORDERS_KEY })
    },
  })
}

export function useMarkOrdered() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (poId) => {
      const { error } = await supabase.rpc('mark_purchase_order_ordered', { p_po_id: poId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PURCHASE_ORDERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['purchase-order'] })
    },
  })
}

export interface ReceiptLineInput {
  purchase_order_item_id: string
  qty_received_now: number
}

export function useReceivePurchaseOrderItems() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, { poId: string; receipts: ReceiptLineInput[] }>({
    mutationFn: async ({ poId, receipts }) => {
      const { error } = await supabase.rpc('receive_purchase_order_items', {
        p_po_id: poId,
        p_receipts: receipts as unknown as Record<string, unknown>[],
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PURCHASE_ORDERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['purchase-order'] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export function useCancelPurchaseOrder() {
  const queryClient = useQueryClient()

  return useMutation<void, Error, string>({
    mutationFn: async (poId) => {
      const { error } = await supabase.rpc('cancel_purchase_order', { p_po_id: poId })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: PURCHASE_ORDERS_KEY })
      queryClient.invalidateQueries({ queryKey: ['purchase-order'] })
    },
  })
}
