import { STAFF_PERFORMANCE_KEY, useActiveShift } from '../staff/hooks'
import { useActiveLocation } from '../locations/useActiveLocation'
import { CUSTOMER_HISTORY_KEY } from '../customers/hooks'
import { GIFT_CARDS_KEY } from '../gift-cards/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { DEMO_TENANT_ID } from '../../lib/constants'
import { supabase } from '../../lib/supabase'

export interface RefundItem {
  id: string
  refund_id: string
  order_item_id: string
  qty_refunded: number
  amount_refunded: number
}

export interface Refund {
  id: string
  order_id: string
  reason: string | null
  total_refunded: number
  created_at: string
  refund_items: RefundItem[]
}

export interface OrderItemRow {
  id: string
  order_id: string
  item_id: string
  qty: number
  unit_price: number
  discount_amount: number
  items: { name: string } | null
}

export interface OrderDetail {
  id: string
  status: string
  subtotal: number
  tax: number
  total: number
  discount: number
  discount_reason: string | null
  customer_id: string | null
  created_at: string
  order_items: OrderItemRow[]
  refunds: Refund[]
}

export function refundedQtyForItem(order: OrderDetail, orderItemId: string): number {
  let sum = 0
  for (const refund of order.refunds ?? []) {
    for (const ri of refund.refund_items ?? []) {
      if (ri.order_item_id === orderItemId) {
        sum += Number(ri.qty_refunded)
      }
    }
  }
  return sum
}

export function useOrderLookup(orderId: string) {
  return useQuery<OrderDetail | null>({
    queryKey: ['order-lookup', orderId],
    queryFn: async () => {
      if (!orderId) return null
      const { data, error } = await supabase
        .from('orders')
        .select('*, order_items(*, items(name)), refunds(*, refund_items(*))')
        .eq('tenant_id', DEMO_TENANT_ID)
        .eq('id', orderId)
        .maybeSingle()

      if (error) throw error
      return (data ?? null) as OrderDetail | null
    },
    enabled: orderId.length === 36,
  })
}

export function useVoidOrder() {
  const { activeLocationId } = useActiveLocation()
  const activeShift = useActiveShift(activeLocationId)
  const queryClient = useQueryClient()

  return useMutation<void, Error, { orderId: string; reason?: string | null }>({
    mutationFn: async ({ orderId, reason }) => {
      if (!activeLocationId) throw new Error('No active location selected')
      const fresh = await activeShift.refetch()
      if (fresh.error) throw fresh.error
      const { error } = await supabase.rpc('void_order', {
        p_shift_id: fresh.data?.id ?? null,
        p_order_id: orderId,
        p_reason: reason,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STAFF_PERFORMANCE_KEY })
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: ['order-lookup'] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}

export interface RefundLineInput {
  order_item_id: string
  qty_refunded: number
}

export function useRefundOrderItems() {
  const { activeLocationId } = useActiveLocation()
  const activeShift = useActiveShift(activeLocationId)
  const queryClient = useQueryClient()

  return useMutation<string, Error, { orderId: string; lines: RefundLineInput[]; reason?: string | null; issueAsStoreCredit?: boolean }>({
    mutationFn: async ({ orderId, lines, reason, issueAsStoreCredit = false }) => {
      if (!activeLocationId) throw new Error('No active location selected')
      const fresh = await activeShift.refetch()
      if (fresh.error) throw fresh.error
      const { data, error } = await supabase.rpc('refund_order_items', {
        p_shift_id: fresh.data?.id ?? null,
        p_order_id: orderId,
        p_lines: lines as unknown as Record<string, unknown>[],
        p_reason: reason,
        p_issue_as_store_credit: issueAsStoreCredit,
      })
      if (error) throw error
      return data as string
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: STAFF_PERFORMANCE_KEY })
      queryClient.invalidateQueries({ queryKey: ['shift-close'] })
      queryClient.invalidateQueries({ queryKey: CUSTOMER_HISTORY_KEY })
      queryClient.invalidateQueries({ queryKey: GIFT_CARDS_KEY })
      queryClient.invalidateQueries({ queryKey: ['order-lookup'] })
      queryClient.invalidateQueries({ queryKey: ['items', DEMO_TENANT_ID] })
    },
  })
}
